import { test, expect } from "@playwright/test";
import { rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { enterWindow } from "./helpers.js";
import { resetBefore } from "./reset-before.js";

const root = process.env.UAI_E2E_ROOT as string;

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "boards"), { recursive: true, force: true });
  await rm(join(root, ".uai", "canvas.json"), { force: true });
  await mkdir(join(root, ".uai", "boards"), { recursive: true });
  await writeFile(join(root, ".uai", "prototype", "index.html"), '<html><head></head><body><div data-uai-id="hud.hpbar" id="hpbar"><span>HP:100</span></div></body></html>');
  await resetBefore(root);
  await page.goto(process.env.UAI_E2E_URL as string);
});

test("お題を作りカードで案を試して書き込んで削除できる", async ({ page }) => {
  await enterWindow(page, "after");
  const target = page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]');
  await target.click({ button: "right" });
  await page.getByRole("menuitem", { name: "この部品でお題を作る" }).click();
  await page.getByPlaceholder("hpbar").fill("hpbar");
  await page.getByRole("button", { name: "作成" }).click();
  await expect(page.locator('.canvas-card[data-object="card:hpbar:original"]')).toBeVisible();

  const folderA = join(root, "variant-a");
  const folderB = join(root, "variant-b");
  await mkdir(folderA, { recursive: true });
  await mkdir(folderB, { recursive: true });
  await writeFile(join(folderA, "part.html"), '<div data-uai-id="hud.hpbar"><span>案A</span></div>');
  await writeFile(join(folderA, "part.css"), '[data-uai-id="hud.hpbar"]{color:red}');
  await writeFile(join(folderB, "part.html"), '<div data-uai-id="hud.hpbar"><span>案B</span></div>');
  await writeFile(join(folderB, "part.css"), '[data-uai-id="hud.hpbar"]{color:blue}');
  const cli = join(process.cwd(), "dist", "cli.js");
  const addA = spawnSync(process.execPath, [cli, "variant", "add", "hpbar", folderA, "--model", "gemini-3-pro", "--effort", "high"], { cwd: root, encoding: "utf8" });
  const addB = spawnSync(process.execPath, [cli, "variant", "add", "hpbar", folderB, "--model", "gpt-5.5", "--effort", "medium"], { cwd: root, encoding: "utf8" });
  expect(addA.status, addA.stderr || addA.stdout).toBe(0);
  expect(addB.status, addB.stderr || addB.stdout).toBe(0);
  await expect(page.locator('.canvas-card[data-object="card:hpbar:A"]')).toBeVisible();
  await expect(page.locator('.canvas-card[data-object="card:hpbar:B"]')).toBeVisible();
  await expect(page.locator('.canvas-card[data-object="card:hpbar:B"]')).toContainText("gpt-5.5 · medium");

  await page.locator('.canvas-card[data-object="card:hpbar:B"] .card-trial').click();
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]')).toContainText("案B");
  await page.keyboard.press("Control+z");
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]')).toContainText("HP:100");
  await page.locator('.canvas-card[data-object="card:hpbar:B"] .card-trial').click();
  await page.locator('.canvas-card[data-object="card:hpbar:B"] .card-trial').click();
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]')).toContainText("HP:100");

  await page.locator('.canvas-card[data-object="card:hpbar:B"] .card-trial').click();
  await page.locator('.canvas-window[data-window="after"] .window-title').click({ button: "right" });
  await page.getByRole("menuitem", { name: "試し中の案を書き込む" }).click();
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]')).toContainText("案B");

  await page.locator('.canvas-card[data-object="card:hpbar:B"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "この案を削除" }).click();
  await page.getByRole("button", { name: "削除する" }).click();
  await expect(page.locator('.canvas-card[data-object="card:hpbar:B"]')).toHaveCount(0);
});

test("カードに入ってバケツで塗るとカードの未対応になる", async ({ page }) => {
  await enterWindow(page, "after");
  await page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "この部品でお題を作る" }).click();
  await page.getByPlaceholder("hpbar").fill("hpbar");
  await page.getByRole("button", { name: "作成" }).click();

  const card = page.locator('.canvas-card[data-object="card:hpbar:original"]');
  await card.dblclick();
  await page.locator("#bucket-mode").click();
  // バケツの層がクリックを受けるので、要素の位置を座標でクリックする
  const box = await card.frameLocator("iframe").locator('[data-uai-id="hud.hpbar"]').boundingBox();
  if (!box) throw new Error("カードの中の要素を取得できませんでした");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

  await expect.poll(async () => {
    const result = await page.evaluate(async () => {
      const response = await fetch("/api/instructions");
      const instructions = await response.json() as Array<{ status: string; screen: string }>;
      return instructions.filter((item) => item.status === "pending" && item.screen === "card:hpbar:original").length;
    });
    return result;
  }).toBeGreaterThan(0);
});

test("カードの中でRの範囲指定をすると画面IDがカードになる", async ({ page }) => {
  await enterWindow(page, "after");
  await page.frameLocator("#after-frame").locator('[data-uai-id="hud.hpbar"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "この部品でお題を作る" }).click();
  await page.getByPlaceholder("hpbar").fill("hpbar");
  await page.getByRole("button", { name: "作成" }).click();

  const card = page.locator('.canvas-card[data-object="card:hpbar:original"]');
  await card.dblclick();
  await page.locator("#select-mode").click();
  const target = card.frameLocator("iframe").locator('[data-uai-id="hud.hpbar"]');
  const box = await target.boundingBox();
  if (!box) throw new Error("カード内の要素を取得できませんでした");
  await page.mouse.move(box.x + 2, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height - 2);
  await page.mouse.up();
  await page.locator("#instruction-comment").fill("高さを調整する");
  await page.locator("#instruction-add").click();
  await expect.poll(async () => {
    const result = await page.evaluate(async () => {
      const response = await fetch("/api/instructions");
      return await response.json() as Array<{ pane: string; screen: string }>;
    });
    return result[0];
  }).toMatchObject({ pane: "after", screen: "card:hpbar:original" });
});
