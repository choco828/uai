import { readFile } from "node:fs/promises";
import type { MappingItem, SourceFile } from "../types.js";

interface UnityObject { fileId: string; classId: number; name?: string; gameObject?: string; father?: string }

export function parseUnityHierarchy(text: string): string[] {
  const objects = parseUnityObjects(text);
  const gameObjects = new Map(objects.filter((item) => item.classId === 1 && item.name !== undefined).map((item) => [item.fileId, item.name || ""]));
  const transformToGameObject = new Map(objects.filter((item) => item.gameObject).map((item) => [item.fileId, item.gameObject || ""]));
  const parents = new Map<string, string>();
  const unresolvedParents = new Set<string>();
  for (const item of objects) {
    if ((item.classId === 4 || item.classId === 224) && item.gameObject && item.father && item.father !== "0") {
      const parentId = transformToGameObject.get(item.father);
      if (parentId) parents.set(item.gameObject, parentId);
      else unresolvedParents.add(item.gameObject);
    }
  }
  const paths: string[] = [];
  for (const [id, name] of gameObjects) {
    const path = objectPath(id, name, gameObjects, parents, unresolvedParents);
    if (path) paths.push(path);
  }
  return paths;
}

function parseUnityObjects(text: string): UnityObject[] {
  // prefab のネストでは "--- !u!1 &123 stripped" のように末尾に stripped が付く
  const docs = text.split(/^--- !u!(\d+) &(\S+)(?: stripped)?\s*$/m);
  const objects: UnityObject[] = [];
  for (let index = 1; index + 2 < docs.length; index += 3) {
    const classId = Number(docs[index]);
    const fileId = docs[index + 1];
    const body = docs[index + 2];
    const name = /^\s*m_Name:\s*(.*?)\s*$/m.exec(body)?.[1];
    const gameObject = /^\s*m_GameObject:\s*\{fileID:\s*(\d+)\s*\}/m.exec(body)?.[1];
    const father = /^\s*m_Father:\s*\{fileID:\s*(\d+)\s*\}/m.exec(body)?.[1];
    objects.push({ fileId, classId, name, gameObject, father });
  }
  return objects;
}

function objectPath(id: string, name: string, names: Map<string, string>, parents: Map<string, string>, unresolved: Set<string>): string {
  if (unresolved.has(id)) return "";
  const parts = [name];
  const seen = new Set([id]);
  let current = parents.get(id);
  while (current && names.has(current) && !seen.has(current)) {
    seen.add(current);
    parts.unshift(names.get(current) || "");
    current = parents.get(current);
  }
  return current && current !== "0" && !names.has(current) ? "" : parts.filter(Boolean).join("/");
}

export async function scanUnityTarget(target: string, files: SourceFile[]): Promise<MappingItem> {
  const candidates: Array<{ file: string; path: string }> = [];
  for (const file of files) {
    const text = await readFile(file.absolute, "utf8").catch(() => "");
    for (const path of parseUnityHierarchy(text)) if (path === target || path.endsWith(`/${target}`)) candidates.push({ file: file.relative, path });
  }
  const status = candidates.length === 1 ? "ok" : candidates.length ? "ambiguous" : "missing";
  return { page: "", id: "", target, status, files: [...new Set(candidates.map((item) => item.file))], detail: candidates.length > 1 ? `${candidates.length} 件の階層が一致しました` : undefined };
}
