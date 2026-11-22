import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { startServer } from "../src/server/server.js";

const roots: string[] = [];
async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-api-porting-")); roots.push(root);
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeConfig(root, { ...DEFAULT_CONFIG, adopt: { gitCommit: false } });
  await writeFile(join(root, ".uai", "prototype", "index.html"), "<p>page</p>");
  return root;
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("移植 API", () => {
  it("canvas APIと採用側検証を扱う", async () => {
    const root = await project();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      expect(await (await fetch(`${base}/api/canvas`)).json()).toEqual({ canvas: null });
      const put = await fetch(`${base}/api/canvas`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ objects: [{ id: "x", kind: "custom", x: 1, y: 2 }], camera: { x: 0, y: 0, zoom: 1 } }) });
      expect(put.status).toBe(200);
      expect((await (await fetch(`${base}/api/canvas`)).json() as { canvas: { objects: unknown[] } }).canvas.objects).toHaveLength(1);
      const bad = await fetch(`${base}/api/canvas`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ objects: "x" }) });
      expect(bad.status).toBe(400);
      const broken = await fetch(`${base}/api/canvas`, { method: "PUT", headers: { "content-type": "application/json" }, body: "{" });
      expect(broken.status).toBe(400);
      const invalidAdopt = await fetch(`${base}/api/adopt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ summary: "なし" }) });
      expect(invalidAdopt.status).toBe(400);
      expect((await invalidAdopt.json() as { error: string }).error).toContain("採用側");
      const adopt = await fetch(`${base}/api/adopt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ side: "after", summary: "更新" }) });
      expect(adopt.status).toBe(200);
    } finally { await server.close(); }
  });
  it("対応表と未移植キューを返し、portQueue を通知する", async () => {
    const root = await project();
    await writeFile(join(root, ".uai", "port-queue.json"), JSON.stringify([{ id: "entry-1", adoptedAt: "2026-01-01", fromSnapshot: null, summary: "更新", ported: false, files: [{ path: "index.html", status: "modified" }] }]));
    const server = await startServer(root);
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    try {
      await new Promise<void>((resolve) => socket.once("open", resolve));
      const base = `http://127.0.0.1:${server.port}`;
      expect((await fetch(`${base}/api/mapping`)).status).toBe(200);
      expect(await (await fetch(`${base}/api/port-queue`)).json()).toHaveLength(1);
      expect(await (await fetch(`${base}/api/port-queue?all=true`)).json()).toHaveLength(1);
      const notification = new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("portQueue 通知がありません")), 3000);
        socket.once("message", (data) => { clearTimeout(timer); resolve(String(data)); });
      });
      const marked = await fetch(`${base}/api/port-queue/entry-1/ported`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: "反映しました" }) });
      expect(marked.ok).toBe(true);
      expect(JSON.parse(await notification)).toEqual({ type: "portQueue" });
      expect(await (await fetch(`${base}/api/port-queue`)).json()).toEqual([]);
      expect((await (await fetch(`${base}/api/port-queue/entry-1/ported`, { method: "POST", body: "{}" })).json() as { ported: boolean }).ported).toBe(true);
      const invalid = await fetch(`${base}/api/port-queue/entry-1/ported`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: 2 }) });
      expect(invalid.status).toBe(400);
    } finally { socket.close(); await server.close(); }
  });

  it("比較入力を検証し、日本語のエラーを返す", async () => {
    const root = await project(); const server = await startServer(root);
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/api/compare-real`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ screen: "index.html", source: "unknown" })
      });
      expect(response.status).toBe(400);
      expect((await response.json() as { error: string }).error).toContain("入力内容");
      const unsafe = await fetch(`http://127.0.0.1:${server.port}/api/compare-real`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ screen: "../out.html", source: "image", imagePath: "missing.png" })
      });
      expect(unsafe.status).toBe(500);
      expect((await unsafe.json() as { error: string }).error).toContain("prototype 内");
    } finally { await server.close(); }
  });
});
