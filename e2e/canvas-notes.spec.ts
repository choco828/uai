import { test, expect, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";

const root = process.env.UAI_E2E_ROOT as string;

async function placeNote(page: Page): Promise<void> {
  const stage = await page.locator("#stage").boundingBox();
  if (!stage) throw new Error("キャンバスを取得できませんでした");
  await page.locator("#note-mode").click();
  await page.mouse.click(stage.x + 32, stage.y + 32);
  await expect(page.locator(".canvas-note")).toHaveCount(1);
  await page.keyboard.type("買い物リスト");
  await page.mouse.click(stage.x + 8, stage.y + 8);
}

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "canvas.json"), { force: true });
  await rm(join(root, ".uai", "boards"), { recursive: true, force: true });
  await rm(join(root, ".uai", "instructions.json"), { force: true });
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<html lang="ja"><body><main><button data-uai-id="note.button">ボタン</button></main></body></html>');
  await resetBefore(root);
  await page.goto(process.env.UAI_E2E_URL as string);
  await expect(page.locator("#zoom-reset")).not.toHaveText("100%");
});

test("メモを置いて文字を入れ、再読み込みしても残る", async ({ page }) => {
  await placeNote(page);
  await expect(page.locator(".canvas-note .note-content")).toHaveText("買い物リスト");
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.locator(".canvas-note")).toHaveCount(1);
  await expect(page.locator(".canvas-note .note-content")).toHaveText("買い物リスト");
});

test("メモを Delete で消し、Ctrl+Z で戻せる", async ({ page }) => {
  await placeNote(page);
  await page.locator(".canvas-note").click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".canvas-note")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".canvas-note")).toHaveCount(1);
});
