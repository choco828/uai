import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { initProject } from "../src/commands/init.js";
import { startServer } from "../src/server/server.js";

const roots: string[] = [];

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-api-eval-"));
  roots.push(root);
  await initProject({ cwd: root, agent: "generic" });
  const scenarios = join(root, ".uai", "scenarios");
  await mkdir(scenarios, { recursive: true });
  await writeFile(join(scenarios, "slow.yaml"), "name: slow\nsteps:\n  - wait: 800\n  - capture: final\n");
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("評価 API", () => {
  it("評価中は 409 を返し、レポート画像を配信して traversal を拒否する", async () => {
    const root = await project();
    const server = await startServer(root);
    const base = `http://127.0.0.1:${server.port}`;
    try {
      const first = fetch(`${base}/api/evaluate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario: "slow", level: 0 }) });
      const busy = await fetch(`${base}/api/evaluate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario: "slow" }) });
      expect(busy.status).toBe(409);
      const response = await first;
      expect(response.ok).toBe(true);
      const report = await response.json() as { id: string };
      const imagePath = join(root, ".uai", "reports", report.id, "extra.png");
      await writeFile(imagePath, Buffer.from([137, 80, 78, 71]));
      const image = await fetch(`${base}/reports/${report.id}/extra.png`);
      expect(image.status).toBe(200);
      const traversal = await rawGet(server.port, "/reports/%2e%2e/config.json");
      expect(traversal).toBe(403);
    } finally { await server.close(); }
  }, 60_000);
});

function rawGet(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const outgoing = request({ hostname: "127.0.0.1", port, path, method: "GET" }, (response) => {
      response.resume();
      response.once("end", () => resolve(response.statusCode || 0));
    });
    outgoing.once("error", reject);
    outgoing.end();
  });
}
