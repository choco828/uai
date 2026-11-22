import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProject } from "../src/commands/init.js";
import { copyAfterToBefore } from "../src/core/sides.js";
import { startServer } from "../src/server/server.js";
import { runEvaluation } from "../src/core/evaluation/runner.js";

const roots: string[] = [];

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-evaluation-"));
  roots.push(root);
  await initProject({ cwd: root, agent: "generic" });
  const prototype = join(root, ".uai", "prototype");
  await writeFile(join(prototype, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><button data-uai-id="home.panel-button">Open</button></body></html>');
  await writeFile(join(prototype, "app.css"), "button{width:64px;height:64px;background:blue;color:white}");
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("評価ランナー", () => {
  it("スナップショットとの差と tapTarget をレポート・PNG に保存する", async () => {
    const root = await project();
    await copyAfterToBefore(root);
    await writeFile(join(root, ".uai", "prototype", "app.css"), "button{width:36px;height:36px;background:red;color:white}");
    const scenarios = join(root, ".uai", "scenarios");
    await mkdir(scenarios, { recursive: true });
    await writeFile(join(scenarios, "visual.yaml"), "name: visual\nstart: index.html\nsteps:\n  - capture: final\n");
    const server = await startServer(root);
    try {
      const pane = await fetch(`http://127.0.0.1:${server.port}/pane/before/index.html`);
      expect(pane.status).toBe(200);
      const report = await runEvaluation(root, "visual", { level: 1 });
      expect(report.captures[0].diff.styleChanges.some((change) => change.id === "home.panel-button")).toBe(true);
      expect(report.captures[0].diff.newIssues.some((issue) => issue.kind === "tapTarget")).toBe(true);
      expect(report.captures[0].diff.changedRegion).not.toBeNull();
      expect(report.captures[0].images.cropBefore).toBeTruthy();
      expect(await readFile(join(root, ".uai", "reports", report.id, report.captures[0].images.before))).toBeTruthy();
      expect(await readFile(join(root, ".uai", "reports", report.id, report.captures[0].images.cropAfter!))).toBeTruthy();
      expect(await readFile(join(root, ".uai", ".gitignore"), "utf8")).toContain("reports/");
    } finally { await server.close(); }
  }, 60_000);
});
