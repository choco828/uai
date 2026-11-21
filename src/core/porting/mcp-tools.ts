import { findProjectRoot } from "../paths.js";
import { isRuntimeAlive, readRuntime } from "../runtime-file.js";
import { loadConfig } from "../config.js";
import { readImage } from "../evaluation/images.js";
import { verifyMapping, summarizeMapping } from "./verify-map.js";
import { compareReal } from "./real-compare.js";
import { summarizeReal } from "./summary.js";
import { markPorted, readPortDiff, readPortQueue, type PortQueueItem } from "./queue.js";
import type { RealCompareInput, RealReport } from "./types.js";

export type PortingContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: "image/png" };

export async function mcpVerifyMapping(cwd = process.cwd()): Promise<string> {
  const report = await verifyMapping(requiredRoot(cwd));
  return summarizeMapping(report);
}

export async function mcpCompareReal(cwd: string, input: RealCompareInput, level: 0 | 1 | 2 = 0): Promise<{ content: PortingContent[]; isError: false }> {
  const root = requiredRoot(cwd);
  const report = await compareReal(root, input);
  const config = await loadConfig(root);
  const note = config.evaluation.delegateToSubagent ? "\n領域の画像確認はサブエージェントに委譲し、結論だけを受け取ってください。" : "";
  const content: PortingContent[] = [{ type: "text", text: `${report.id}\n${summarizeReal(report, config.evaluation.tokenBudget)}${note}` }];
  if (level >= 1) await addRegionImages(root, report, content);
  if (level === 2) await addFullImages(root, report, content);
  return { content, isError: false };
}

export async function mcpPortQueue(cwd = process.cwd(), all = false): Promise<Array<PortQueueItem & { diff: string }>> {
  const root = requiredRoot(cwd);
  const queue = await readPortQueue(root);
  return Promise.all(queue.filter((item) => all || !item.ported).map(async (item) => ({ ...item, diff: (await safeDiff(root, item.id)).split("\n").slice(0, 200).join("\n") })));
}

export async function mcpPortDiff(cwd: string, id: string): Promise<string> { return readPortDiff(requiredRoot(cwd), id); }

export async function mcpMarkPorted(cwd: string, id: string, note?: string): Promise<PortQueueItem> {
  const root = requiredRoot(cwd);
  if (await isRuntimeAlive(root)) {
    const runtime = await readRuntime(root);
    if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/port-queue/${encodeURIComponent(id)}/ported`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note })
    });
    const value = await response.json() as PortQueueItem & { error?: string };
    if (!response.ok) throw new Error(value.error || "移植済みにできませんでした");
    return value;
  }
  return markPorted(root, id, note);
}

async function safeDiff(root: string, id: string): Promise<string> {
  try { return await readPortDiff(root, id); }
  catch { return ""; }
}

async function addRegionImages(root: string, report: RealReport, content: PortingContent[]): Promise<void> {
  for (const region of report.regions) {
    if (region.mockImage) content.push(await imageContent(root, report.id, region.mockImage));
    if (region.realImage) content.push(await imageContent(root, report.id, region.realImage));
  }
}

async function addFullImages(root: string, report: RealReport, content: PortingContent[]): Promise<void> {
  content.push(await imageContent(root, report.id, report.images.diff));
  content.push(await imageContent(root, report.id, report.images.real));
}

async function imageContent(root: string, id: string, filename: string): Promise<PortingContent> {
  const path = `${root}/.uai/reports/${id}`;
  return { type: "image", data: (await readImage(path, filename)).toString("base64"), mimeType: "image/png" };
}

function requiredRoot(cwd: string): string {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  return root;
}
