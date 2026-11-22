import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MAX_CANVAS_ASSET_BYTES, canvasAssetExtension, isCanvasAssetName, saveCanvasAsset
} from "../src/core/canvas-assets.js";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { startServer } from "../src/server/server.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-assets-"));
  roots.push(root);
  await mkdir(join(root, ".uai"), { recursive: true });
  return root;
}

async function project(): Promise<string> {
  const root = await makeRoot();
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeConfig(root, { ...DEFAULT_CONFIG, adopt: { gitCommit: false } });
  await writeFile(join(root, ".uai", "prototype", "index.html"), "<p>page</p>");
  return root;
}

describe("canvas assets", () => {
  it("content-type から拡張子を決める", () => {
    expect(canvasAssetExtension("image/png")).toBe("png");
    expect(canvasAssetExtension("image/jpeg; charset=binary")).toBe("jpg");
    expect(canvasAssetExtension("IMAGE/WEBP")).toBe("webp");
    expect(canvasAssetExtension("text/plain")).toBeNull();
    expect(canvasAssetExtension(undefined)).toBeNull();
  });
  it("配信してよいファイル名だけを受け付ける", () => {
    expect(isCanvasAssetName(`${"a".repeat(40)}.png`)).toBe(true);
    expect(isCanvasAssetName(`${"0".repeat(40)}.gif`)).toBe(true);
    expect(isCanvasAssetName("abc.png")).toBe(false);
    expect(isCanvasAssetName(`${"a".repeat(40)}.jpeg`)).toBe(false);
    expect(isCanvasAssetName(`${"a".repeat(40)}.png/../x`)).toBe(false);
  });
  it("保存すると sha1 の名前になり、同じ画像は同じファイル名になる", async () => {
    const root = await makeRoot();
    const bytes = Buffer.from("same-image");
    const first = await saveCanvasAsset(root, bytes, "image/png");
    const second = await saveCanvasAsset(root, bytes, "image/png");
    expect(first.name).toMatch(/^[0-9a-f]{40}\.png$/);
    expect(second.name).toBe(first.name);
    expect(first.url).toBe(`/canvas-assets/${first.name}`);
    expect(await readFile(join(root, ".uai", "canvas-assets", first.name))).toEqual(bytes);
    const other = await saveCanvasAsset(root, Buffer.from("other-image"), "image/webp");
    expect(other.name).not.toBe(first.name);
    expect(other.name.endsWith(".webp")).toBe(true);
  });
  it("形式と大きさを検査する", async () => {
    const root = await makeRoot();
    await expect(saveCanvasAsset(root, Buffer.from("x"), "text/plain")).rejects.toThrow("対応していない画像");
    await expect(saveCanvasAsset(root, Buffer.alloc(0), "image/png")).rejects.toThrow("空");
    await expect(saveCanvasAsset(root, Buffer.alloc(MAX_CANVAS_ASSET_BYTES + 1), "image/png")).rejects.toThrow("大きすぎます");
  });
});

describe("canvas assets API", () => {
  it("画像を保存し、同じ URL で配信する", async () => {
    const root = await project();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01, 0x02, 0x03]);
      const post = await fetch(`${base}/api/canvas-assets`, { method: "POST", headers: { "content-type": "image/png" }, body: bytes });
      expect(post.status).toBe(200);
      const value = await post.json() as { url: string };
      expect(value.url).toMatch(/^\/canvas-assets\/[0-9a-f]{40}\.png$/);
      const again = await fetch(`${base}/api/canvas-assets`, { method: "POST", headers: { "content-type": "image/png" }, body: bytes });
      expect((await again.json() as { url: string }).url).toBe(value.url);
      const get = await fetch(`${base}${value.url}`);
      expect(get.status).toBe(200);
      expect(get.headers.get("content-type")).toContain("image/png");
      expect(Buffer.from(await get.arrayBuffer())).toEqual(bytes);
      const badType = await fetch(`${base}/api/canvas-assets`, { method: "POST", headers: { "content-type": "text/plain" }, body: bytes });
      expect(badType.status).toBe(400);
      expect((await badType.json() as { error: string }).error).toContain("対応していない画像");
      expect((await fetch(`${base}/canvas-assets/not-a-hash.png`)).status).toBe(404);
      expect((await fetch(`${base}/canvas-assets/${"a".repeat(40)}.png`)).status).toBe(404);
    } finally { await server.close(); }
  });
});
