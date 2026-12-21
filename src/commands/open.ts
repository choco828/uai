import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findProjectRoot, getPaths } from "../core/paths.js";
import { isRuntimeAlive, readRuntime, readRuntime as getRuntime } from "../core/runtime-file.js";
import { info, error } from "../core/log.js";

export interface OpenResult {
  url: string;
}

export function browserLaunchCommand(url: string, platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  if (platform === "win32") return { command: "cmd", args: ["/c", "start", "", url] };
  if (platform === "darwin") return { command: "open", args: [url] };
  return { command: "xdg-open", args: [url] };
}

export async function openProject(cwd: string = process.cwd(), noBrowser = false): Promise<OpenResult> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  let runtime = await readRuntime(root);
  if (!runtime || !await isRuntimeAlive(root)) runtime = await startAndWait(root);
  const url = `http://127.0.0.1:${runtime.port}/`;
  if (!noBrowser) {
    const { command, args } = browserLaunchCommand(url);
    const child = spawn(command, args, { detached: false, windowsHide: true, stdio: "ignore" });
    child.on("error", () => {});
  }
  if (!noBrowser) info(url);
  return { url };
}

async function startAndWait(root: string) {
  const cliPath = resolve(dirname(fileURLToPath(import.meta.url)), "..", "cli.js");
  const child = spawn(process.execPath, [cliPath, "serve"], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    await sleep(100);
    if (await isRuntimeAlive(root)) {
      const runtime = await getRuntime(root);
      if (runtime) return runtime;
    }
  }
  throw new Error("サーバーが 10 秒以内に起動しませんでした");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}
