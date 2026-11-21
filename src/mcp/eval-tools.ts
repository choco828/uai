import { findProjectRoot, getPaths } from "../core/paths.js";
import { loadConfig } from "../core/config.js";
import { isRuntimeAlive, readRuntime } from "../core/runtime-file.js";
import { runEvaluation } from "../core/evaluation/runner.js";
import { readImage } from "../core/evaluation/images.js";
import { listScenarios, readReport, saveScenario } from "../core/evaluation/storage.js";
import { summarize } from "../core/evaluation/summary.js";
import type { Report } from "../core/evaluation/types.js";

type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: "image/png" };

export async function mcpListScenarios(cwd = process.cwd()) {
  return listScenarios(requiredRoot(cwd));
}

export async function mcpSaveScenario(cwd: string, name: string, yaml: string) {
  return saveScenario(requiredRoot(cwd), name, yaml);
}

export async function mcpEvaluate(cwd: string, scenario: string, level: 0 | 1 | 2 = 0): Promise<{ content: McpContent[]; isError: false }> {
  const root = requiredRoot(cwd);
  const report = await evaluate(root, scenario, level);
  const config = await loadConfig(root);
  const text = `${report.id}\n${summarize(report, config.evaluation.tokenBudget)}${delegateNote(config.evaluation.delegateToSubagent)}`;
  return { content: await contentFor(root, report, level, text), isError: false };
}

export async function mcpGetReport(cwd: string, reportId: string, level: 0 | 1 | 2 = 0, detail = false): Promise<{ content: McpContent[]; isError: false }> {
  const root = requiredRoot(cwd);
  const report = await readReport(root, reportId);
  const config = await loadConfig(root);
  const text = `${report.id}\n${summarize(report, detail ? 1_000_000_000 : config.evaluation.tokenBudget)}${delegateNote(config.evaluation.delegateToSubagent)}`;
  return { content: await contentFor(root, report, level, text), isError: false };
}

async function evaluate(root: string, scenario: string, level: 0 | 1 | 2): Promise<Report> {
  if (!await isRuntimeAlive(root)) return runEvaluation(root, scenario, { level });
  const runtime = await readRuntime(root);
  if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
  const response = await fetch(`http://127.0.0.1:${runtime.port}/api/evaluate`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario, level })
  });
  const value = await response.json() as Report & { error?: string };
  if (!response.ok) throw new Error(value.error || "評価に失敗しました");
  return value;
}

async function contentFor(root: string, report: Report, level: 0 | 1 | 2, text: string): Promise<McpContent[]> {
  const content: McpContent[] = [{ type: "text", text }];
  const directory = `${getPaths(root).uai}/reports/${report.id}`;
  if (level >= 1) for (const capture of report.captures) {
    for (const filename of [capture.images.cropBefore, capture.images.cropAfter]) {
      if (filename) content.push(await imageContent(directory, filename));
    }
  }
  if (level === 2) for (const capture of report.captures) {
    content.push(await imageContent(directory, capture.images.before));
    content.push(await imageContent(directory, capture.images.after));
  }
  return content;
}

async function imageContent(directory: string, filename: string): Promise<McpContent> {
  return { type: "image", data: (await readImage(directory, filename)).toString("base64"), mimeType: "image/png" };
}

function delegateNote(enabled: boolean): string {
  return enabled ? "\n画像の確認は安価なモデルのサブエージェントに任せ、結論だけを受け取ってください。段階 2(全体の画像)は人に頼まれたときだけ使ってください" : "";
}

function requiredRoot(cwd: string): string {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  return root;
}
