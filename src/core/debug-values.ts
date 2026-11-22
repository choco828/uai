import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { getPaths } from "./paths.js";
import { parseDebugValues, type DebugValues } from "../shared/debug.js";

export async function readDebugValues(root: string): Promise<DebugValues> {
  const path = getPaths(root).debugValues;
  try {
    const text = await readFile(path, "utf8");
    return parseDebugValues(JSON.parse(text));
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return {};
    if (cause instanceof SyntaxError) throw new Error("デバッグ値の形式が正しくありません");
    if (cause instanceof Error && cause.message === "デバッグ値の形式が正しくありません") throw cause;
    throw new Error(`デバッグ値を読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function writeDebugValues(root: string, values: DebugValues): Promise<void> {
  const parsed = parseDebugValues(values);
  const path = getPaths(root).debugValues;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(parsed, null, 2) + "\n", "utf8");
}
