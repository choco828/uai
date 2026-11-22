import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { initProject } from "../src/commands/init.js";

describe("initProject", () => {
  it("案くらべの案配置手順を AI ガイドに書く", async () => {
    const root = await mkdtemp(join(tmpdir(), "uai-init-"));
    try {
      await initProject({ target: "web", agent: "claude", cwd: root });
      const guide = await readFile(join(root, "CLAUDE.md"), "utf8");
      expect(guide).toContain("案くらべ");
      expect(guide).toContain("uai_variant_add");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
