import { readdir, stat } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import type { ScanResult, SourceFile } from "../types.js";

const EXCLUDED = new Set(["node_modules", "library", "temp", "logs", "obj", "build", ".gradle", ".git", ".uai", "dist"]);
const MAX_FILES = 5000;

export async function scanFiles(root: string, extensions: string[]): Promise<ScanResult> {
  const files: SourceFile[] = [];
  const wanted = new Set(extensions.map((item) => item.toLowerCase()));
  let visited = 0;
  let truncated = false;
  async function visit(directory: string): Promise<void> {
    if (truncated) return;
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      if (truncated) return;
      if (entry.isDirectory() && EXCLUDED.has(entry.name.toLowerCase())) continue;
      const absolute = resolve(directory, entry.name);
      if (entry.isDirectory()) { await visit(absolute); continue; }
      if (!entry.isFile()) continue;
      visited += 1;
      if (visited > MAX_FILES) { truncated = true; return; }
      const extension = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
      if (wanted.has(extension)) files.push({ absolute, relative: relative(root, absolute).split(sep).join("/") });
    }
  }
  await visit(resolve(root));
  return { files, truncated, scannedFiles: Math.min(visited, MAX_FILES) };
}

export async function isFile(path: string): Promise<boolean> {
  try { return (await stat(path)).isFile(); }
  catch { return false; }
}

export function insideRoot(root: string, path: string): boolean {
  const base = resolve(root);
  const candidate = resolve(base, path);
  return candidate === base || candidate.startsWith(`${base}${sep}`);
}
