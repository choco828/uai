import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

export default async function globalSetup(): Promise<() => Promise<void>> {
  const root = await mkdtemp(join(tmpdir(), "uai-e2e-"));
  await mkdir(root, { recursive: true });
  const cli = join(process.cwd(), "dist", "cli.js");
  await runNode(cli, ["init"], root);
  const server = spawn(process.execPath, [cli, "serve"], { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
  server.unref();
  const runtimePath = join(root, ".uai", "runtime.json");
  const deadline = Date.now() + 10_000;
  let port = 0;
  while (Date.now() < deadline) {
    try {
      const runtime = JSON.parse(await readFile(runtimePath, "utf8"));
      port = runtime.port;
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!port) throw new Error("E2E サーバーを起動できませんでした");
  process.env.UAI_E2E_ROOT = root;
  process.env.UAI_E2E_URL = `http://127.0.0.1:${port}/`;
  return async () => {
    try {
      const runtime = JSON.parse(await readFile(runtimePath, "utf8"));
      if (runtime.pid) process.kill(runtime.pid, "SIGTERM");
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500));
    await rm(root, { recursive: true, force: true });
  };
}

function runNode(script: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, stdio: "ignore", windowsHide: true });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`初期化に失敗しました: ${code}`)));
  });
}
