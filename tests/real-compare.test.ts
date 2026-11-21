import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { initProject } from "../src/commands/init.js";
import { startServer } from "../src/server/server.js";
import { compareReal } from "../src/core/porting/real-compare.js";
import { mcpCompareReal } from "../src/core/porting/mcp-tools.js";
import { readRealImage, resolveDevice } from "../src/core/porting/real-sources.js";

const roots: string[] = [];
const html = (color: string) => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0}button{position:absolute;left:40px;top:40px;width:120px;height:64px;background:${color};color:white;border:0}</style></head><body><button data-uai-id="color.button" data-uai-target="index.html#Button">Action</button></body></html>`;

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-real-compare-")); roots.push(root);
  await initProject({ cwd: root, agent: "generic" });
  await writeFile(join(root, ".uai", "prototype", "index.html"), html("#ff0000"));
  return root;
}

async function screenshot(url: string, type: "png" | "jpeg" = "png"): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("button")!).backgroundColor !== "rgba(0, 0, 0, 0)");
    await page.evaluate(() => document.fonts.ready);
    return await page.screenshot({ type, fullPage: false });
  } finally { await browser.close(); }
}

afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("compareReal", () => {
  it("画像入力で一致率を計算し、差分領域に要素 ID を付ける", async () => {
    const root = await fixture();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const baseline = await screenshot(`${base}/pane/after/index.html`);
      const baselinePath = join(root, "baseline.png"); await writeFile(baselinePath, baseline);
      const same = await compareReal(root, { screen: "index.html", source: "image", imagePath: baselinePath });
      expect(same.differenceRate).toBeLessThan(0.02);
      expect(same.images).toEqual({ real: "real.png", mock: "mock.png", diff: "diff.png" });
      expect((await stat(join(root, ".uai", "reports", same.id, "report.json"))).isFile()).toBe(true);

      await writeFile(join(root, ".uai", "prototype", "index.html"), html("#0000ff"));
      const changed = await compareReal(root, { screen: "index.html", source: "image", imagePath: baselinePath });
      expect(changed.regions.length).toBeGreaterThan(0);
      expect(changed.regions[0].elements.some((item) => item.id === "color.button")).toBe(true);
      expect(changed.regions[0].elements[0].target).toBe("index.html#Button");

      const allCrops = readdirReports(root, changed.id);
      expect(await allCrops).toContain("diff.png");
      expect(resolveDevice().id).toBe("pixel8");
      expect(resolveDevice("game-landscape").width).toBe(640);
      expect(() => resolveDevice("unknown")).toThrow("端末プリセット");
      await expect(readRealImage(root, "missing.png")).rejects.toThrow("実機画像");
    } finally { await server.close(); }
  }, 60_000);

  it("Android の注入経路と URL の画面取得を通す", async () => {
    const root = await fixture();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const pixels = await screenshot(`${base}/pane/after/index.html`);
      const android = await compareReal(root, { screen: "index.html", source: "android" }, { captureAndroid: async () => pixels });
      expect(android.source).toBe("android");
      const fromUrl = await compareReal(root, { screen: "index.html", source: "url", url: `${base}/pane/after/index.html`, device: "pixel8" });
      expect(fromUrl.source).toBe("url");
      expect(fromUrl.differenceRate).toBeLessThan(0.02);
      const jpeg = await screenshot(`${base}/pane/after/index.html`, "jpeg");
      const jpegPath = join(root, "image.jpg"); await writeFile(jpegPath, jpeg);
      expect((await compareReal(root, { screen: "index.html", source: "image", imagePath: jpegPath })).source).toBe("image");
      await expect(compareReal(root, { screen: "../outside.html", source: "image", imagePath: jpegPath })).rejects.toThrow("prototype 内");
    } finally { await server.close(); }
  }, 60_000);

  it("MCP の段階 0 はテキスト、段階 1 は領域画像を返す", async () => {
    const root = await fixture();
    const server = await startServer(root);
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const baseline = await screenshot(`${base}/pane/after/index.html`);
      const baselinePath = join(root, "baseline.png"); await writeFile(baselinePath, baseline);
      await writeFile(join(root, ".uai", "prototype", "index.html"), html("#00aa00"));
      const input = { screen: "index.html", source: "image" as const, imagePath: baselinePath };
      const level0 = await mcpCompareReal(root, input, 0);
      expect(level0.content).toHaveLength(1); expect(level0.content[0].type).toBe("text");
      const level1 = await mcpCompareReal(root, input, 1);
      expect(level1.content[0].type).toBe("text");
      expect(level1.content.some((item) => item.type === "image" && item.data.length > 0)).toBe(true);
    } finally { await server.close(); }
  }, 60_000);
});

async function readdirReports(root: string, id: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  return readdir(join(root, ".uai", "reports", id));
}
