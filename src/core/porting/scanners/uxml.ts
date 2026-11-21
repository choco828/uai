import { readFile } from "node:fs/promises";
import type { MappingItem, SourceFile } from "../types.js";

export async function scanUxml(target: string, files: SourceFile[]): Promise<MappingItem> {
  const matchedFiles: string[] = [];
  let count = 0;
  for (const file of files) {
    const text = await readFile(file.absolute, "utf8").catch(() => "");
    const name = /\bname\s*=\s*(["'])(.*?)\1/g;
    for (const item of text.matchAll(name)) if (item[2] === target) { matchedFiles.push(file.relative); count += 1; }
  }
  return { page: "", id: "", target, status: count === 1 ? "ok" : count ? "ambiguous" : "missing", files: [...new Set(matchedFiles)], detail: count > 1 ? `${count} 件の name が一致しました` : undefined };
}
