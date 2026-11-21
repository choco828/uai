import { readFile, writeFile } from "node:fs/promises";
import { getPaths } from "./paths.js";

export interface UaiState {
  activeSnapshot: string | null;
}

export async function readState(root: string): Promise<UaiState> {
  try {
    return JSON.parse(await readFile(getPaths(root).state, "utf8")) as UaiState;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return { activeSnapshot: null };
    throw new Error(`スナップショット状態を読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function writeState(root: string, state: UaiState): Promise<void> {
  await writeFile(getPaths(root).state, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}
