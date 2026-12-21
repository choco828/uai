import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { initProject } from "../src/commands/init.js";
import { browserLaunchCommand } from "../src/commands/open.js";

describe("initProject", () => {
  it("案くらべの案配置手順を AI ガイドに書く", async () => {
    const root = await mkdtemp(join(tmpdir(), "uai-init-"));
    try {
      await initProject({ target: "web", agent: "claude", cwd: root });
      const guide = await readFile(join(root, "CLAUDE.md"), "utf8");
      expect(guide).toContain("案くらべ");
      expect(guide).toContain("uai_variant_add");
      expect(guide).not.toContain("agy");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("generic 指定時に CLI ガイドを AGENTS.md に書く", async () => {
    const root = await mkdtemp(join(tmpdir(), "uai-init-generic-"));
    try {
      await initProject({ target: "web", agent: "generic", cwd: root });
      const guide = await readFile(join(root, "AGENTS.md"), "utf8");
      expect(guide).toContain("uai variant update <お題> <文字> [<フォルダ>] [--model <モデル名>] [--effort <エフォート>]");
      expect(guide).toContain("uai open");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("browserLaunchCommand", () => {
  it("OS ごとにブラウザ起動コマンドを返す", () => {
    expect(browserLaunchCommand("http://127.0.0.1:3000/", "win32")).toEqual({
      command: "cmd",
      args: ["/c", "start", "", "http://127.0.0.1:3000/"]
    });
    expect(browserLaunchCommand("http://127.0.0.1:3000/", "darwin")).toEqual({
      command: "open",
      args: ["http://127.0.0.1:3000/"]
    });
    expect(browserLaunchCommand("http://127.0.0.1:3000/", "linux")).toEqual({
      command: "xdg-open",
      args: ["http://127.0.0.1:3000/"]
    });
  });
});
