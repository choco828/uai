import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { MappingItem, SourceFile } from "../types.js";

export async function scanKotlin(target: string, files: SourceFile[]): Promise<MappingItem> {
  const [fileName, exportName] = target.split("#", 2);
  const matches: string[] = [];
  for (const file of files.filter((item) => basename(item.relative) === fileName)) {
    const text = await readFile(file.absolute, "utf8").catch(() => "");
    if (!exportName || new RegExp(`@Composable[\\s\\S]{0,300}?\\bfun\\s+${escapeRegex(exportName)}\\s*\\(`).test(text)) matches.push(file.relative);
  }
  const status = matches.length === 1 ? "ok" : matches.length ? "ambiguous" : "missing";
  return { page: "", id: "", target, status, files: matches, detail: matches.length > 1 ? `${matches.length} 件のファイルが一致しました` : undefined };
}

function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
