import { mkdir, readFile, writeFile } from "node:fs/promises";
import { getPaths } from "./paths.js";
import { parseCanvas, type CanvasState } from "../shared/canvas-model.js";

/** .uai/canvas.json を読む。まだなければ null(画面側が初期配置を作る) */
export async function readCanvas(root: string): Promise<CanvasState | null> {
  let text: string;
  try { text = await readFile(getPaths(root).canvas, "utf8"); }
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw cause;
  }
  try { return parseCanvas(JSON.parse(text)); }
  catch (cause) { throw new Error(`キャンバスファイルを読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`); }
}

/** 検証してから保存する。不正なら例外(書き込まない) */
export async function writeCanvas(root: string, value: unknown): Promise<CanvasState> {
  const state = parseCanvas(value);
  await mkdir(getPaths(root).uai, { recursive: true });
  await writeFile(getPaths(root).canvas, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  return state;
}
