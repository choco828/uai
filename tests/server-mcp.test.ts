import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/core/config.js";
import { startServer } from "../src/server/server.js";
import { writeInstructions } from "../src/core/instructions.js";
import { mcpStatus, mcpSnapshot, mcpGetInstructions, mcpSetInstructionStatus, mcpPortQueue } from "../src/mcp/tools.js";
import WebSocket from "ws";
import { openProject } from "../src/commands/open.js";
import { textResult } from "../src/commands/mcp.js";

const tempDirs: string[] = [];

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-server-"));
  tempDirs.push(root);
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeFile(join(root, ".uai", "config.json"), JSON.stringify(DEFAULT_CONFIG));
  await writeFile(join(root, ".uai", "prototype", "index.html"), "<html><head></head><body><h1>モック</h1></body></html>");
  await writeFile(join(root, ".uai", "prototype", "style.css"), "body{color:red}");
  return root;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("サーバー統合", () => {
  it("health・state・pane・snapshot・rejectを提供する", async () => {
    const root = await project();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      expect((await fetch(`${base}/api/health`)).ok).toBe(true);
      expect((await fetch(`${base}/`)).ok).toBe(true);
      const stateResponse = await fetch(`${base}/api/state`);
      expect(stateResponse.ok).toBe(true);
      expect(await stateResponse.json()).toMatchObject({ target: "web" });
      const paneResponse = await fetch(`${base}/pane/after/index.html`);
      const paneHtml = await paneResponse.text();
      expect(paneHtml).toContain('data-uai-pane="after"');
      expect(paneResponse.headers.get("x-uai-no-snapshot")).toBeNull();
      const beforeResponse = await fetch(`${base}/pane/before/index.html`);
      expect(beforeResponse.headers.get("x-uai-no-snapshot")).toBe("1");
      expect((await fetch(`${base}/api/snapshot`, { method: "POST" })).ok).toBe(true);
      const rejectResponse = await fetch(`${base}/api/reject`, { method: "POST" });
      expect(rejectResponse.ok).toBe(true);
      expect((await fetch(`${base}/`, { method: "POST" })).status).toBe(404);
      expect((await fetch(`${base}/pane/before/index.html`)).ok).toBe(true);
      expect((await fetch(`${base}/pane/after/missing.html`)).status).toBe(404);
      expect((await fetch(`${base}/`, { method: "POST" })).status).toBe(404);
      expect((await openProject(root, true)).url).toBe(base + "/");
      expect((await mcpSnapshot(root)).name).toBeTruthy();
      expect((await fetch(`${base}/api/instructions`)).ok).toBe(true);
      const validEdit = await fetch(`${base}/api/instructions`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: "", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 10, 10], elements: [],
          edit: { kind: "bucket", scope: "element", id: "home.panel", property: "background-color", from: "rgb(0, 0, 0)", to: "#ff0000" } })
      });
      expect(validEdit.status).toBe(201);
      const invalidEdit = await fetch(`${base}/api/instructions`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: "", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 10, 10], elements: [],
          edit: { kind: "bucket", scope: "element", id: "home.panel", property: "invalid", from: "rgb(0, 0, 0)", to: "#ff0000" } })
      });
      expect(invalidEdit.status).toBe(400);
      expect((await fetch(`${base}/api/adopt`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).ok).toBe(true);
      expect((await fetch(`${base}/api/adopt`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" })).status).toBe(500);
    } finally {
      await server.close();
    }
  }, 15000);

  it("prototype変更でafterへのreloadを通知する", async () => {
    const root = await project();
    const server = await startServer(root);
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await new Promise<void>((resolve) => socket.once("open", resolve));
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>更新済み</h1>");
    const message = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("reload通知がありません")), 3000);
      socket.once("message", (data) => { clearTimeout(timer); resolve(String(data)); });
    });
    expect(JSON.parse(message)).toMatchObject({ type: "reload", pane: "after" });
    socket.close();
    await server.close();
  }, 15000);

  it("静的ファイルと禁止パスを処理する", async () => {
    const root = await project();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      expect((await fetch(`${base}/pane/after/style.css`)).ok).toBe(true);
      expect((await fetch(`${base}/app/app.css`)).ok).toBe(true);
      expect((await fetch(`${base}/app/app.css`, { method: "POST" })).status).toBe(404);
      expect((await fetch(`${base}/`)).ok).toBe(true);
      expect((await fetch(`${base}/app/app.css`)).ok).toBe(true);
      expect((await fetch(`${base}/missing`)).status).toBe(404);
    } finally {
      await server.close();
    }
  }, 15000);
});

describe("MCPツール", () => {
  it("MCPテキスト応答を作れる", () => {
    expect(textResult({ ok: true }).content[0].text).toContain("true");
  });
  it("status・snapshot・instructions・port queueを動作させる", async () => {
    const root = await project();
    await writeInstructions(root, [{ id: "i1", text: "余白", status: "pending", createdAt: "2026-01-01" }]);
    expect((await mcpStatus(root)).target).toBe("web");
    expect((await mcpSnapshot(root)).name).toBeTruthy();
    expect(await mcpGetInstructions(root, "pending")).toHaveLength(1);
    expect((await mcpSetInstructionStatus(root, "i1", "done")).status).toBe("done");
    expect(await mcpPortQueue(root)).toEqual([]);
    expect(await mcpGetInstructions(root, "adopted")).toEqual([]);
  });
  it("未初期化プロジェクトでは利用者向けエラーになる", async () => {
    const root = await project();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await expect(mcpStatus(root)).rejects.toThrow("uai init を先に実行してください");
    await expect(mcpSnapshot(root)).rejects.toThrow("uai init を先に実行してください");
    await expect(mcpGetInstructions(root)).rejects.toThrow("uai init を先に実行してください");
    await expect(mcpSetInstructionStatus(root, "1", "done")).rejects.toThrow("uai init を先に実行してください");
    await expect(mcpPortQueue(root)).rejects.toThrow("uai init を先に実行してください");
  });
  it("壊れた移植キューは利用者向けエラーになる", async () => {
    const root = await project();
    await writeFile(join(root, ".uai", "port-queue.json"), "{");
    await expect(mcpPortQueue(root)).rejects.toThrow("移植キュー");
  });
});
