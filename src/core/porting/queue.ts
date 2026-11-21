import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { getPaths } from "../paths.js";
import { readInstructions, writeInstructions } from "../instructions.js";
import { lineDiff } from "./line-diff.js";

export interface PortFile { path: string; status: "added" | "modified" | "removed" }
export interface PortQueueItem {
  id: string; adoptedAt: string; fromSnapshot: string | null; summary?: string;
  diffFile?: string; files?: PortFile[]; instructions?: string[];
  ported?: boolean; portedAt?: string; note?: string;
}

export async function appendAdoption(root: string, base: Pick<PortQueueItem, "id" | "adoptedAt" | "fromSnapshot" | "summary">): Promise<PortQueueItem> {
  const paths = getPaths(root);
  const queue = await readPortQueue(root);
  const changes = await comparePrototype(root, base.fromSnapshot);
  const instructions = await readInstructions(root);
  const done = instructions.filter((item) => item.status === "done");
  const nextInstructions = instructions.map((item) => item.status === "done" ? { ...item, status: "adopted" as const, updatedAt: base.adoptedAt } : item);
  await writeInstructions(root, nextInstructions);
  const diffFile = `.uai/port/${safeName(base.id)}.diff`;
  await mkdir(join(paths.uai, "port"), { recursive: true });
  await writeFile(join(root, diffFile), changes.diff, "utf8");
  const entry: PortQueueItem = { ...base, diffFile, files: changes.files, instructions: done.map((item) => item.id), ported: false };
  await writeFile(paths.portQueue, `${JSON.stringify([...queue, entry], null, 2)}\n`, "utf8");
  return entry;
}

export async function readPortQueue(root: string): Promise<PortQueueItem[]> {
  try {
    const value: unknown = JSON.parse(await readFile(getPaths(root).portQueue, "utf8"));
    if (!Array.isArray(value)) throw new Error("形式が配列ではありません");
    return value.filter((item): item is PortQueueItem => Boolean(item && typeof item === "object" && typeof item.id === "string"));
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`移植キューを読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function readPortDiff(root: string, id: string): Promise<string> {
  const item = (await readPortQueue(root)).find((entry) => entry.id === id);
  if (!item?.diffFile) throw new Error(`移植差分が見つかりません: ${id}`);
  const path = resolve(root, item.diffFile);
  if (!path.startsWith(`${resolve(getPaths(root).uai, "port")}${sep}`)) throw new Error("移植差分のパスが正しくありません");
  try { return await readFile(path, "utf8"); }
  catch { throw new Error(`移植差分が見つかりません: ${id}`); }
}

export async function markPorted(root: string, id: string, note?: string): Promise<PortQueueItem> {
  const queue = await readPortQueue(root);
  const found = queue.find((item) => item.id === id);
  if (!found) throw new Error(`移植キューの項目が見つかりません: ${id}`);
  const updated = { ...found, ported: true, portedAt: new Date().toISOString(), ...(note === undefined ? {} : { note }) };
  await writeFile(getPaths(root).portQueue, `${JSON.stringify(queue.map((item) => item.id === id ? updated : item), null, 2)}\n`, "utf8");
  return updated;
}

export async function rejectDoneInstructions(root: string): Promise<void> {
  const instructions = await readInstructions(root);
  const now = new Date().toISOString();
  await writeInstructions(root, instructions.map((item) => item.status === "done" ? { ...item, status: "rejected", updatedAt: now } : item));
}

async function comparePrototype(root: string, snapshotName: string | null): Promise<{ files: PortFile[]; diff: string }> {
  const paths = getPaths(root);
  const oldRoot = snapshotName && safeSnapshotName(snapshotName) ? join(paths.snapshots, snapshotName) : "";
  const oldFiles = oldRoot && await isDirectory(oldRoot) ? await listFiles(oldRoot) : new Map<string, string>();
  const newFiles = await listFiles(paths.prototype);
  const names = [...new Set([...oldFiles.keys(), ...newFiles.keys()])].sort();
  const files: PortFile[] = [];
  const chunks: string[] = [];
  for (const name of names) {
    const oldText = oldFiles.get(name); const newText = newFiles.get(name);
    if (oldText === newText) continue;
    const status = oldText === undefined ? "added" : newText === undefined ? "removed" : "modified";
    files.push({ path: name, status });
    const body = isBinary(oldText) || isBinary(newText) ? "(バイナリファイルのため差分は省略)" : lineDiff(oldText || "", newText || "");
    chunks.push(`--- ${status === "added" ? "/dev/null" : `a/${name}`}\n+++ ${status === "removed" ? "/dev/null" : `b/${name}`}\n${body}`);
  }
  return { files, diff: chunks.join("\n\n") };
}

async function listFiles(directory: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  async function visit(folder: string): Promise<void> {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) result.set(relative(directory, path).split(sep).join("/"), await readText(path));
    }
  }
  await visit(directory);
  return result;
}

const BINARY_MARK = "\u0000binary:";

/** 画像やフォントは行単位の差分にしない。内容のハッシュだけを持ち、変化の有無だけを比べる */
async function readText(path: string): Promise<string> {
  const buffer = await readFile(path).catch(() => Buffer.alloc(0));
  if (buffer.subarray(0, 8000).includes(0)) return `${BINARY_MARK}${createHash("sha1").update(buffer).digest("hex")}`;
  return buffer.toString("utf8");
}

function isBinary(text: string | undefined): boolean {
  return text?.startsWith(BINARY_MARK) ?? false;
}

async function isDirectory(path: string): Promise<boolean> {
  try { return (await stat(path)).isDirectory(); }
  catch { return false; }
}

function safeName(id: string): string { return id.replace(/[^A-Za-z0-9._-]/g, "_"); }

function safeSnapshotName(name: string): boolean {
  const expected = /^\d{8}-\d{6}-\d{3}$/;
  return expected.test(name) && !name.includes("..") && !name.includes("/") && !name.includes("\\");
}
