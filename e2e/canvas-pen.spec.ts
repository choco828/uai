import { expect, test } from "@playwright/test";
import { rm } from "node:fs/promises";
import { join } from "node:path";

const root = process.env.UAI_E2E_ROOT as string;

test.beforeEach(async () => {
  await rm(join(root, ".uai", "canvas.json"), { force: true });
  await rm(join(root, ".uai", "boards"), { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#layer-list .layer-row")).toHaveCount(2);
});

test("ペンで線を描き、元に戻す", async ({ page }) => {
  const layers = page.locator("#layer-list .layer-row");
  const before = await layers.count();
  const stage = await page.locator("#stage").boundingBox();
  if (!stage) throw new Error("キャンバスが見つかりません");
  await page.click("#pen-mode");
  await page.mouse.move(stage.x + 30, stage.y + 30);
  await page.mouse.down();
  await page.mouse.move(stage.x + 70, stage.y + 60);
  await page.mouse.up();
  await expect(page.locator(".layer-name", { hasText: "線" })).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(layers).toHaveCount(before);
});

test("消しゴムで線を消す", async ({ page }) => {
  const stage = await page.locator("#stage").boundingBox();
  if (!stage) throw new Error("キャンバスが見つかりません");
  await page.click("#pen-mode");
  await page.mouse.move(stage.x + 30, stage.y + 30);
  await page.mouse.down();
  await page.mouse.move(stage.x + 100, stage.y + 30);
  await page.mouse.up();
  await expect(page.locator(".canvas-stroke")).toHaveCount(1);
  await page.click("#eraser-mode");
  await page.mouse.click(stage.x + 60, stage.y + 30);
  await expect(page.locator(".canvas-stroke")).toHaveCount(0);
});

test("範囲ドラッグで変更前と変更後を選ぶ", async ({ page }) => {
  const before = await page.locator('[data-window="before"]').boundingBox();
  const after = await page.locator('[data-window="after"]').boundingBox();
  if (!before || !after) throw new Error("変更前・変更後の窓が見つかりません");
  const start = { x: Math.min(before.x, after.x) - 8, y: Math.min(before.y, after.y) - 8 };
  const end = { x: Math.max(before.x + before.width, after.x + after.width) + 8, y: Math.max(before.y + before.height, after.y + after.height) + 8 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
  await expect(page.locator('[data-window="before"].selected')).toBeVisible();
  await expect(page.locator('[data-window="after"].selected')).toBeVisible();
});

test("変更後を囲んだ線から指示範囲を選ぶ", async ({ page }) => {
  const after = await page.locator('[data-window="after"]').boundingBox();
  if (!after) throw new Error("変更後の窓が見つかりません");
  const left = after.x + 30;
  const top = after.y + 50;
  const right = Math.min(after.x + after.width - 20, left + 90);
  const bottom = Math.min(after.y + after.height - 20, top + 80);
  await page.click("#pen-mode");
  await page.mouse.move(left, top);
  await page.mouse.down();
  await page.mouse.move(right, top);
  await page.mouse.move(right, bottom);
  await page.mouse.move(left, bottom);
  await page.mouse.move(left, top);
  await page.mouse.up();
  const path = page.locator(".canvas-stroke path:not(.stroke-hit)");
  const line = await path.boundingBox();
  if (!line) throw new Error("囲み線が見つかりません");
  await page.mouse.click(line.x + line.width / 2, line.y, { button: "right" });
  await page.getByRole("menuitem", { name: "この範囲でモック修正を書く" }).click();
  const panel = page.locator("#instructions-panel");
  await expect(panel).toBeVisible();
  await expect(panel).not.toBeEmpty();
});
