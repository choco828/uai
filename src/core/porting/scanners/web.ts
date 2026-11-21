import { readFile } from "node:fs/promises";
import { insideRoot, isFile } from "./files.js";
import type { MappingItem } from "../types.js";

export async function scanWeb(root: string, target: string): Promise<MappingItem> {
  const [relativePath, exportName] = target.split("#", 2);
  if (!insideRoot(root, relativePath)) return { page: "", id: "", target, status: "missing", detail: "プロジェクト外のパスです" };
  const path = `${root}/${relativePath}`;
  if (!await isFile(path)) return { page: "", id: "", target, status: "missing", files: [] };
  if (exportName && !hasExport(await readFile(path, "utf8").catch(() => ""), exportName)) return { page: "", id: "", target, status: "missing", files: [] };
  return { page: "", id: "", target, status: "ok", files: [relativePath] };
}

function hasExport(source: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declaration = new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?(?:function|const|class|let)\\s+${escaped}\\b`);
  const list = new RegExp(`\\bexport\\s*\\{[^}]*\\b${escaped}\\b[^}]*\\}`, "s");
  return declaration.test(source) || list.test(source);
}
