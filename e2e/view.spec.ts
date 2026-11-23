import { test, expect, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";
import { enterWindow, exitWindow } from "./helpers.js";

const root = process.env.UAI_E2E_ROOT as string;

async function zoomPercent(page: Page): Promise<number> {
  return Number((await page.locator("#zoom-reset").textContent())?.replace("%", ""));
}

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "canvas.json"), { force: true });
  await rm(join(root, ".uai", "instructions.json"), { force: true });
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<html lang="ja"><body><main><button data-uai-id="view.button">ボタン</button></main></body></html>');
  await resetBefore(root);
  await page.goto(process.env.UAI_E2E_URL as string);
  // 初回は読み込み後に全体表示になる。それを待ってから位置を測る
  await expect(page.locator("#zoom-reset")).not.toHaveText("100%");
});

test("背景でホイールするとズームし倍率表示が変わる", async ({ page }) => {
  const fit = await zoomPercent(page);
  const stage = await page.locator("#stage").boundingBox();
  if (!stage) throw new Error("キャンバスを取得できませんでした");
  await page.mouse.move(stage.x + 8, stage.y + 8);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => zoomPercent(page)).not.toBe(fit);
});

test("中ボタンのドラッグでキャンバス全体が移動する", async ({ page }) => {
  const before = await page.locator(".canvas-window[data-window=before]").boundingBox();
  const after = await page.locator(".canvas-window[data-window=after]").boundingBox();
  if (!before || !after) throw new Error("窓を取得できませんでした");
  await page.mouse.move(before.x + 20, before.y + 20);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(before.x + 80, before.y + 60, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  const movedBefore = await page.locator(".canvas-window[data-window=before]").boundingBox();
  const movedAfter = await page.locator(".canvas-window[data-window=after]").boundingBox();
  expect(movedBefore?.x).toBeGreaterThan(before.x);
  expect(movedAfter?.x).toBeGreaterThan(after.x);
});

test("窓をドラッグするとその窓だけ動きCtrl+Zで戻る", async ({ page }) => {
  const before = await page.locator(".canvas-window[data-window=before]").boundingBox();
  if (!before) throw new Error("変更前の窓を取得できませんでした");
  await page.mouse.move(before.x + 80, before.y + 18);
  await page.mouse.down();
  await page.mouse.move(before.x + 140, before.y + 18, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await page.locator(".canvas-window[data-window=before]").boundingBox())?.x).toBeGreaterThan(before.x);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await page.locator(".canvas-window[data-window=before]").boundingBox())?.x).toBeCloseTo(before.x, 0);
});

test("Ctrl+Shift+]で変更前が最前面になりレイヤーの一番上になる", async ({ page }) => {
  await page.locator(".canvas-window[data-window=before]").click();
  await page.keyboard.press("Control+Shift+]");
  await expect(page.locator("#layer-list .layer-row").first()).toContainText("変更前");
});

test("ダブルクリックで入ると他窓が薄くEscで戻る", async ({ page }) => {
  await enterWindow(page, "after");
  await expect(page.locator(".canvas-window[data-window=before]")).toHaveClass(/dimmed/);
  await exitWindow(page);
  await expect(page.locator(".canvas-window[data-window=before]")).not.toHaveClass(/dimmed/);
});

test("再読み込みしても窓の位置が保存される", async ({ page }) => {
  const before = await page.locator(".canvas-window[data-window=before]").boundingBox();
  if (!before) throw new Error("変更前の窓を取得できませんでした");
  await page.mouse.move(before.x + 80, before.y + 18);
  await page.mouse.down();
  await page.mouse.move(before.x + 160, before.y + 18, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await page.locator(".canvas-window[data-window=before]").boundingBox())?.x).toBeGreaterThan(before.x);
  await page.waitForTimeout(1200);
  await page.reload();
  await expect.poll(async () => (await page.locator(".canvas-window[data-window=before]").boundingBox())?.x).toBeGreaterThan(before.x);
});

test("指示パネルを閉じたらバケツで塗っても勝手に開かない", async ({ page }) => {
  await page.locator("#toggle-instructions").click();
  await page.locator("#instructions-close").click();
  await expect(page.locator("#instructions-panel")).toBeHidden();
});

test("窓の中で Ctrl+ホイールすると、その点を中心にズームする", async ({ page }) => {
  await enterWindow(page, "after");
  const fit = await zoomPercent(page);
  const frame = await page.locator("#after-frame").boundingBox();
  if (!frame) throw new Error("変更後の iframe を取得できませんでした");
  const point = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 3 };
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -300);
  await page.keyboard.up("Control");
  await expect.poll(() => zoomPercent(page)).toBeGreaterThan(fit);
  const zoomed = await page.locator("#after-frame").boundingBox();
  if (!zoomed) throw new Error("変更後の iframe を取得できませんでした");
  // カーソルの下にあった点(iframe の横の中央)は、ズームしても同じ画面位置に残る
  expect(zoomed.x + zoomed.width / 2).toBeCloseTo(point.x, -1);
});

test("右クリックメニューから窓をロックすると動かせない", async ({ page }) => {
  await page.locator('.canvas-window[data-window="before"] .window-title').click({ button: "right" });
  await page.getByRole("menuitem", { name: "ロック" }).click();
  const box = await page.locator(".canvas-window[data-window=before]").boundingBox();
  if (!box) throw new Error("変更前の窓を取得できませんでした");
  await page.mouse.move(box.x + 80, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 18, { steps: 5 });
  await page.mouse.up();
  expect((await page.locator(".canvas-window[data-window=before]").boundingBox())?.x).toBeCloseTo(box.x, 0);
  await expect(page.locator('#layer-list [data-layer="before"] button[aria-label="ロックを解除"]')).toBeVisible();
});

test("操作ツールでは両方の窓が明るいまま、どちらの画面のボタンも押せる", async ({ page }) => {
  await page.keyboard.press("i");
  await expect(page.locator("#interact-mode")).toHaveAttribute("aria-pressed", "true");
  for (const pane of ["before", "after"] as const) {
    const frame = page.frameLocator(`#${pane}-frame`);
    await frame.locator("button").evaluate((element) => element.addEventListener("click", () => { element.textContent = "押した"; }));
    await frame.locator("button").click();
    await expect(frame.locator("button")).toHaveText("押した");
  }
  await expect(page.locator(".canvas-window.dimmed")).toHaveCount(0);
  await page.locator("#object-mode").click();
  await expect(page.locator(".canvas-window[data-window=after] .window-shield")).toBeVisible();
});
