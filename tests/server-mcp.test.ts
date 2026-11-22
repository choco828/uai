import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../src/core/config.js";
import { startServer } from "../src/server/server.js";
import { writeInstructions } from "../src/core/instructions.js";
import { mcpStatus, mcpCopyAfterToBefore, mcpCopyBeforeToAfter, mcpGetInstructions, mcpSetInstructionStatus, mcpPortQueue, mcpGetDebugValues } from "../src/mcp/tools.js";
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
  it("デバッグ値をGET・PUTでき、不正な形式は400になる", async () => {
    const root = await project();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      expect(await (await fetch(`${base}/api/debug-values`)).json()).toEqual({});
      const value = { 演出: { 幅: { type: "slider", default: 50, linked: true, before: 50, after: 50, unit: "px", min: 10, max: 200, step: 1 } } };
      const put = await fetch(`${base}/api/debug-values`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
      expect(put.status).toBe(200);
      expect(await (await fetch(`${base}/api/debug-values`)).json()).toEqual(value);
      expect((await fetch(`${base}/api/debug-values`, { method: "PUT", body: "{" })).status).toBe(400);
    } finally {
      await server.close();
    }
  });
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
      const beforeResponse = await fetch(`${base}/pane/before/index.html`);
      expect(beforeResponse.ok).toBe(true);
      expect((await fetch(`${base}/api/copy-to-before`, { method: "POST" })).ok).toBe(true);
      expect((await fetch(`${base}/api/snapshot`, { method: "POST" })).ok).toBe(true);
      const rejectResponse = await fetch(`${base}/api/reject`, { method: "POST" });
      expect(rejectResponse.ok).toBe(true);
      expect((await fetch(`${base}/`, { method: "POST" })).status).toBe(404);
      expect((await fetch(`${base}/pane/before/index.html`)).ok).toBe(true);
      expect((await fetch(`${base}/pane/after/missing.html`)).status).toBe(404);
      expect((await fetch(`${base}/`, { method: "POST" })).status).toBe(404);
      expect((await openProject(root, true)).url).toBe(base + "/");
      expect((await mcpCopyAfterToBefore(root)).backup).toBeTruthy();
      expect((await mcpCopyBeforeToAfter(root)).backup).toBeTruthy();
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
      expect((await fetch(`${base}/api/adopt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ side: "after" }) })).ok).toBe(true);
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
    const status = await mcpStatus(root);
    expect(status.beforeDir).toBe(join(root, ".uai", "before"));
    expect(status.afterDir).toBe(join(root, ".uai", "prototype"));
    expect((await mcpCopyAfterToBefore(root)).backup).toBeTruthy();
    expect((await mcpCopyBeforeToAfter(root)).backup).toBeTruthy();
    expect(await mcpGetInstructions(root, "pending")).toHaveLength(1);
    expect((await mcpSetInstructionStatus(root, "i1", "done")).status).toBe("done");
    expect(await mcpPortQueue(root)).toEqual([]);
    expect(await mcpGetInstructions(root, "adopted")).toEqual([]);
    expect(await mcpGetDebugValues(root)).toEqual({});
  });
  it("未初期化プロジェクトでは利用者向けエラーになる", async () => {
    const root = await project();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await expect(mcpStatus(root)).rejects.toThrow("uai init を先に実行してください");
    await expect(mcpCopyAfterToBefore(root)).rejects.toThrow("uai init を先に実行してください");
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
