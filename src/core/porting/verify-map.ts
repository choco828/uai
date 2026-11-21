import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { loadConfig } from "../config.js";
import { getPaths } from "../paths.js";
import { scanFiles } from "./scanners/files.js";
import { scanUnityTarget } from "./scanners/unity-yaml.js";
import { scanUxml } from "./scanners/uxml.js";
import { scanKotlin } from "./scanners/kotlin.js";
import { scanWeb } from "./scanners/web.js";
import type { MappingItem, MappingReport, SourceFile, ScanResult } from "./types.js";

interface PrototypeElement { id: string; target?: string; hasIdChild: boolean }
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

export async function verifyMapping(root: string): Promise<MappingReport> {
  const config = await loadConfig(root);
  const prototypes = await prototypePages(getPaths(root).prototype);
  const source = await sourceFiles(root, config.target);
  const duplicateIds: MappingReport["duplicateIds"] = [];
  const noTarget: MappingReport["noTarget"] = [];
  const mappings: MappingItem[] = [];
  const targets = new Map<string, MappingItem>();
  for (const page of prototypes.pages) {
    const elements = parsePrototype(await readFile(page.absolute, "utf8"));
    collectPageIssues(page.relative, elements, duplicateIds, noTarget);
    for (const element of elements) {
      if (!element.target) continue;
      let result = targets.get(element.target);
      if (!result) {
        result = await verifyTarget(root, config.target, element.target, source.files);
        targets.set(element.target, result);
      }
      mappings.push({ ...result, page: page.relative, id: element.id });
    }
  }
  return { target: config.target, duplicateIds, noTarget, mappings, truncated: prototypes.truncated || source.truncated, scannedFiles: prototypes.scannedFiles + source.scannedFiles };
}

async function sourceFiles(root: string, target: string): Promise<ScanResult> {
  if (target === "web") return { files: [], truncated: false, scannedFiles: 0 };
  const extensions = target === "unity-ugui" ? [".prefab", ".unity"] : target === "unity-uitk" ? [".uxml"] : [".kt"];
  const directory = target === "unity-ugui" ? join(root, "Assets") : root;
  const result = await scanFiles(directory, extensions);
  if (target !== "unity-ugui") return result;
  return { ...result, files: result.files.map((file) => ({ ...file, relative: `Assets/${file.relative}` })) };
}

async function verifyTarget(root: string, kind: string, target: string, files: SourceFile[]): Promise<MappingItem> {
  if (kind === "unity-ugui") return scanUnityTarget(target, files);
  if (kind === "unity-uitk") return scanUxml(target, files);
  if (kind === "compose") return scanKotlin(target, files);
  return scanWeb(root, target);
}

async function prototypePages(directory: string): Promise<{ pages: SourceFile[]; truncated: boolean; scannedFiles: number }> {
  const pages: SourceFile[] = [];
  let count = 0;
  let truncated = false;
  async function visit(folder: string): Promise<void> {
    let entries;
    try { entries = await readdir(folder, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      if (truncated) return;
      const absolute = join(folder, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile()) {
        count += 1;
        if (count > 5000) { truncated = true; return; }
        if (entry.name.toLowerCase().endsWith(".html")) pages.push({ absolute, relative: relative(directory, absolute).split(sep).join("/") });
      }
    }
  }
  await visit(resolve(directory));
  return { pages, truncated, scannedFiles: Math.min(count, 5000) };
}

function parsePrototype(html: string): PrototypeElement[] {
  const elements: PrototypeElement[] = [];
  const stack: Array<{ tag: string; idElement?: PrototypeElement }> = [];
  const tags = /<\/?([A-Za-z][\w:-]*)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/g;
  for (const match of html.matchAll(tags)) {
    const raw = match[0];
    const tag = match[1].toLowerCase();
    if (raw.startsWith("</")) { closeTag(stack, tag); continue; }
    const attrs = readAttributes(raw.slice(match[1].length + 1, -1));
    const id = attrs.get("data-uai-id");
    let idElement: PrototypeElement | undefined;
    if (id) {
      idElement = { id, target: attrs.get("data-uai-target"), hasIdChild: false };
      for (const parent of stack) if (parent.idElement) parent.idElement.hasIdChild = true;
      elements.push(idElement);
    }
    if (!VOID_TAGS.has(tag) && !/\/\s*>$/.test(raw)) stack.push({ tag, idElement });
  }
  return elements;
}

function readAttributes(source: string): Map<string, string> {
  const result = new Map<string, string>();
  const expression = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of source.matchAll(expression)) result.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
  return result;
}

function closeTag(stack: Array<{ tag: string; idElement?: PrototypeElement }>, tag: string): void {
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    if (stack[index].tag === tag) { stack.length = index; return; }
  }
}

function collectPageIssues(page: string, elements: PrototypeElement[], duplicates: MappingReport["duplicateIds"], noTarget: MappingReport["noTarget"]): void {
  const counts = new Map<string, number>();
  for (const element of elements) counts.set(element.id, (counts.get(element.id) || 0) + 1);
  for (const [id, count] of counts) if (count > 1) duplicates.push({ page, id });
  for (const element of elements) if (!element.target && !element.hasIdChild) noTarget.push({ page, id: element.id });
}

export function summarizeMapping(report: MappingReport): string {
  const lines: string[] = [];
  const missing = report.mappings.filter((item) => item.status === "missing");
  const ambiguous = report.mappings.filter((item) => item.status === "ambiguous");
  if (missing.length) lines.push(`未検出 (missing) ${missing.length} 件: ${missing.map(formatMapping).join("、")}`);
  if (ambiguous.length) lines.push(`複数候補 ${ambiguous.length} 件: ${ambiguous.map(formatMapping).join("、")}`);
  if (report.duplicateIds.length) lines.push(`重複 ID ${report.duplicateIds.length} 件: ${report.duplicateIds.map((item) => `${item.page}#${item.id}`).join("、")}`);
  if (report.noTarget.length) lines.push(`target 未設定 ${report.noTarget.length} 件: ${report.noTarget.map((item) => `${item.page}#${item.id}`).join("、")}`);
  const ok = report.mappings.filter((item) => item.status === "ok").length;
  if (ok) lines.push(`対応済み ${ok} 件`);
  if (!lines.length) lines.push("対応表に問題はありません");
  if (report.truncated) lines.push("走査は 5,000 件で打ち切られました");
  return lines.join("\n");
}

function formatMapping(item: MappingItem): string { return `${item.page}#${item.id} → ${item.target}`; }
