import { test, expect } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { adoptWindow } from "./helpers.js";
import { resetBefore } from "./reset-before.js";

const root = process.env.UAI_E2E_ROOT as string;

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "checkpoints"), { recursive: true, force: true });
  await rm(join(root, ".uai", "canvas.json"), { force: true });
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<!doctype html><html lang="ja"><body><h1>初期UI</h1></body></html>');
  await resetBefore(root);
  await page.goto(process.env.UAI_E2E_URL as string);
});

test("チェックポイントを保存し、変更前を切り替えてデザイン確定で復元・削除できる", async ({ page }) => {
  const select = page.locator("#before-checkpoint");
  await expect(select).toBeVisible();
  await expect(select.locator("option", { hasText: "初期状態" })).toHaveCount(1);

  // 変更後を v2 にして手動チェックポイント保存
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<!doctype html><html lang="ja"><body><h1>タブ案v2</h1></body></html>');
  await expect(page.frameLocator("#after-frame").getByText("タブ案v2")).toBeVisible({ timeout: 5000 });
  await page.locator("#save-checkpoint").click();
  await page.getByPlaceholder("例: タブ変更前").fill("タブ変更前");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.locator("#toast")).toContainText("チェックポイント「タブ変更前」を保存しました");

  // 変更後をさらに v3 へ進める
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<!doctype html><html lang="ja"><body><h1>最新v3</h1></body></html>');
  await expect(page.frameLocator("#after-frame").getByText("最新v3")).toBeVisible({ timeout: 5000 });

  // 変更前のドロップダウンから「タブ変更前」を選ぶと、変更前画面が v2 になる
  await select.selectOption({ label: "タブ変更前" });
  await expect(page.frameLocator("#before-frame").getByText("タブ案v2")).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.canvas-window[data-window="before"]')).toHaveClass(/showing-checkpoint/);
  await expect(page.locator("#before-checkpoint-delete")).toBeVisible();

  // そのまま変更前でデザイン確定すると、変更後が「タブ案v2」に復元され、ドロップダウンは現在の変更前に戻る
  await adoptWindow(page, "before");
  await expect(page.frameLocator("#after-frame").getByText("タブ案v2")).toBeVisible({ timeout: 5000 });
  await expect(select).toHaveValue("");

  // 再び「タブ変更前」を選んで削除ボタンで削除できる
  await select.selectOption({ label: "タブ変更前" });
  await page.locator("#before-checkpoint-delete").click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.locator("#toast")).toContainText("チェックポイント「タブ変更前」を削除しました");
  await expect(select).toHaveValue("");
  await expect(select.locator("option", { hasText: "タブ変更前" })).toHaveCount(0);
});
