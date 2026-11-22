import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCanvas, writeCanvas } from "../src/core/canvas-store.js";

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-canvas-"));
  roots.push(root);
  await mkdir(join(root, ".uai"), { recursive: true });
  return root;
}

describe("canvas store", () => {
  it("ファイルがなければ null を返す", async () => {
    expect(await readCanvas(await makeRoot())).toBeNull();
  });
  it("保存して読み戻せ、知らない kind の項目も残る", async () => {
    const root = await makeRoot();
    await writeCanvas(root, { objects: [{ id: "x", kind: "custom", x: 3, y: 4, payload: 5 }], camera: { x: 1, y: 2, zoom: 0.5 } });
    const state = await readCanvas(root);
    expect(state?.objects[0].payload).toBe(5);
    expect(state?.camera).toEqual({ x: 1, y: 2, zoom: 0.5 });
    expect(await readFile(join(root, ".uai", "canvas.json"), "utf8")).toContain('\n  "objects"');
  });
  it("不正な内容は保存しない", async () => {
    const root = await makeRoot();
    await expect(writeCanvas(root, { objects: [{ id: "x" }] })).rejects.toThrow("id、kind、x、y");
    expect(await readCanvas(root)).toBeNull();
  });
  it("壊れた canvas.json は日本語のエラーになる", async () => {
    const root = await makeRoot();
    await writeFile(join(root, ".uai", "canvas.json"), "{");
    await expect(readCanvas(root)).rejects.toThrow("キャンバスファイル");
  });
});
