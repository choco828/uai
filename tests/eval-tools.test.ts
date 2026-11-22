import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProject } from "../src/commands/init.js";
import { copyAfterToBefore } from "../src/core/sides.js";
import { startServer } from "../src/server/server.js";
import { mcpEvaluate, mcpGetReport, mcpListScenarios, mcpSaveScenario } from "../src/mcp/eval-tools.js";

const roots: string[] = [];

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-mcp-evaluation-"));
  roots.push(root);
  await initProject({ cwd: root, agent: "generic" });
  const prototype = join(root, ".uai", "prototype");
  await writeFile(join(prototype, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><button data-uai-id="action.button">Action</button></body></html>');
  await writeFile(join(prototype, "app.css"), "button{width:64px;height:64px;background:blue;color:white}");
  await copyAfterToBefore(root);
  await writeFile(join(prototype, "app.css"), "button{width:36px;height:36px;background:red;color:white}");
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("評価 MCP ツール", () => {
  it("一覧と保存で不正な名前・YAML を拒否する", async () => {
    const root = await project();
    expect(await mcpListScenarios(root)).toEqual([]);
    await expect(mcpSaveScenario(root, "Bad", "name: Bad\nsteps: []")).rejects.toThrow("シナリオ名");
    await expect(mcpSaveScenario(root, "valid", "name: valid\nsteps:\n  - wait: 9999")).rejects.toThrow("1 番目");
    await mcpSaveScenario(root, "valid", "name: valid\nsteps:\n  - click: action.button\n  - capture: final\n");
    expect(await mcpListScenarios(root)).toEqual([{ name: "valid", steps: 2, captures: 1 }]);
  });

  it("段階 0/1 の結果と detail レポートを返す", async () => {
    const root = await project();
    await mcpSaveScenario(root, "visual", "name: visual\nsteps:\n  - capture: final\n");
    const server = await startServer(root);
    try {
      const level0 = await mcpEvaluate(root, "visual", 0);
      expect(level0.content[0].type).toBe("text");
      if (level0.content[0].type === "text") expect(level0.content[0].text.split("\n")[0]).toMatch(/^\d{8}-\d{6}-visual$/);
      const level1 = await mcpEvaluate(root, "visual", 1);
      expect(level1.content[0].type).toBe("text");
      expect(level1.content.some((item) => item.type === "image" && item.mimeType === "image/png" && item.data.length > 0)).toBe(true);
      const id = level1.content[0].type === "text" ? level1.content[0].text.split("\n")[0] : "";
      const detail = await mcpGetReport(root, id, 1, true);
      expect(detail.content[0].type).toBe("text");
      if (detail.content[0].type === "text") expect(detail.content[0].text).toContain("tapTarget");
    } finally { await server.close(); }
  }, 60_000);
});
