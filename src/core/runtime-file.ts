import { readFile, writeFile, rm } from "node:fs/promises";
import { getPaths } from "./paths.js";

export interface RuntimeInfo {
  port: number;
  pid: number;
  startedAt: string;
}

export async function readRuntime(root: string): Promise<RuntimeInfo | null> {
  try {
    return JSON.parse(await readFile(getPaths(root).runtime, "utf8")) as RuntimeInfo;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`runtime.json を読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function writeRuntime(root: string, runtime: RuntimeInfo): Promise<void> {
  await writeFile(getPaths(root).runtime, `${JSON.stringify(runtime, null, 2)}\n`, "utf8");
}

export async function clearRuntime(root: string): Promise<void> {
  await rm(getPaths(root).runtime, { force: true });
}

export async function isRuntimeAlive(root: string): Promise<boolean> {
  const runtime = await readRuntime(root);
  if (!runtime) return false;
  try {
    process.kill(runtime.pid, 0);
  } catch {
    return false;
  }
  try {
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/health`);
    return response.ok;
  } catch {
    return false;
  }
}
