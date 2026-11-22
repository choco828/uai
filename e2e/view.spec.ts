import { test, expect, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";

const root = process.env.UAI_E2E_ROOT as string;

async function zoomPercent(page: Page): Promise<number> {
  return Number((await page.locator("#zoom-reset").textContent())?.replace("%", ""));
}

async function phoneBox(page: Page, pane: "before" | "after") {
  const box = await page.locator(`#${pane}-frame`).boundingBox();
  if (!box) throw new Error(`${pane}ペインを取得できませんでした`);
  return box;
}

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "instructions.json"), { force: true });
  await writeFile(join(root, ".uai", "state.json"), JSON.stringify({ activeSnapshot: null }));
  await writeFile(join(root, ".uai", "prototype", "index.html"), `<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><main data-uai-id="view.screen"><button data-uai-id="view.button">ボタン</button></main></body></html>`);
  await writeFile(join(root, ".uai", "prototype", "app.css"), "body{margin:0}main{padding:16px}button{padding:12px;background:#0000ff;color:white}");
  await resetBefore(root);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await page.goto(process.env.UAI_E2E_URL as string);
  await expect(page.locator("#zoom-reset")).not.toHaveText("100%");
});

test("ボタンで拡大縮小し、倍率の表示で全体表示に戻る", async ({ page }) => {
  const fit = await zoomPercent(page);
  await page.locator("#zoom-in").click();
  expect(await zoomPercent(page)).toBeGreaterThan(fit);
  await page.locator("#zoom-out").click();
  await page.locator("#zoom-out").click();
  expect(await zoomPercent(page)).toBeLessThan(fit);
  await page.locator("#zoom-reset").click();
  expect(await zoomPercent(page)).toBe(fit);
});

test("モックの上で Ctrl + ホイールすると左右そろって拡大する", async ({ page }) => {
  const fit = await zoomPercent(page);
  const box = await phoneBox(page, "after");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(fit);
  const before = await phoneBox(page, "before");
  const after = await phoneBox(page, "after");
  expect(before.width).toBeCloseTo(after.width, 0);
});

test("背景でホイールすると拡大縮小する", async ({ page }) => {
  const fit = await zoomPercent(page);
  const viewport = await page.locator('.pane[data-pane="after"] .viewport').boundingBox();
  if (!viewport) throw new Error("画面枠を取得できませんでした");
  await page.mouse.move(viewport.x + 8, viewport.y + 8);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => zoomPercent(page)).toBeLessThan(fit);
});

test("ホイールを押しながらドラッグすると左右そろって移動する", async ({ page }) => {
  const start = await phoneBox(page, "after");
  const startBefore = await phoneBox(page, "before");
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => (await phoneBox(page, "after")).x - start.x).toBeCloseTo(60, 0);
  expect((await phoneBox(page, "after")).y - start.y).toBeCloseTo(40, 0);
  expect((await phoneBox(page, "before")).x - startBefore.x).toBeCloseTo(60, 0);
});

test("指示パネルを閉じたら、バケツで塗っても勝手に開かない", async ({ page }) => {
  await page.locator("#toggle-instructions").click();
  await expect(page.locator("#instructions-panel")).toBeVisible();
  await page.locator("#instructions-close").click();
  await expect(page.locator("#instructions-panel")).toBeHidden();

  await page.locator("#bucket-mode").click();
  const frame = page.locator("#after-frame");
  const box = await phoneBox(page, "after");
  const scale = box.width / await frame.evaluate((element: HTMLIFrameElement) => element.offsetWidth);
  const rect = await page.frameLocator("#after-frame").locator("button").first().evaluate((element) => {
    const value = element.getBoundingClientRect();
    return { x: value.left + value.width / 2, y: value.top + value.height / 2 };
  });
  await page.mouse.click(box.x + rect.x * scale, box.y + rect.y * scale);

  await expect(page.locator("#toggle-instructions")).toHaveClass(/attention/);
  await expect(page.locator("#instructions-panel")).toBeHidden();
  await page.locator("#toggle-instructions").click();
  await expect(page.locator("#instructions-panel")).toBeVisible();
  await expect(page.locator("#toggle-instructions")).not.toHaveClass(/attention/);
});
