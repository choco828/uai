import { test, expect } from "@playwright/test";
import { readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";
import { adoptWindow, copyAfterToBefore, enterWindow, exitWindow } from "./helpers.js";

function root(): string {
  return process.env.UAI_E2E_ROOT as string;
}

async function resetMock(): Promise<void> {
  await rm(join(root(), ".uai", "canvas.json"), { force: true });
  await rm(join(root(), ".uai", "adopted"), { recursive: true, force: true });
  await mkdir(join(root(), ".uai", "prototype"), { recursive: true });
  await writeFile(join(root(), ".uai", "prototype", "index.html"), `<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><main><button id="open-settings" data-uai-id="home.settings-link">設定へ</button><button id="panel-button" data-uai-id="home.panel-button">パネルを開く</button><section id="panel" class="panel" data-uai-id="home.panel">パネル</section></main><style>@keyframes uai-test{from{opacity:.5}to{opacity:1}}body{animation:uai-test 10s ease infinite}.panel{max-height:0;overflow:hidden;transition:max-height 300ms ease}.panel.open{max-height:200px}</style><script>document.querySelector("#panel-button").onclick=()=>document.querySelector("#panel").classList.toggle("open");document.querySelector("#open-settings").onclick=()=>location.href="settings.html"</script></body></html>`);
  await writeFile(join(root(), ".uai", "prototype", "settings.html"), "<html lang=\"ja\"><head><meta charset=\"utf-8\"></head><body><h1>設定画面</h1></body></html>");
  await writeFile(join(root(), ".uai", "prototype", "app.css"), `body{margin:0;font-family:sans-serif}main{padding:16px}header{height:64px}button{padding:12px}#panel{max-height:0;overflow:hidden;transition:max-height 300ms ease}.panel.open{max-height:200px}`);
  await writeFile(join(root(), ".uai", "state.json"), JSON.stringify({ activeSnapshot: null }));
  await resetBefore(root());
  await writeFile(join(root(), ".uai", "port-queue.json"), "[]\n");
  await rm(join(root(), ".uai", "snapshots"), { recursive: true, force: true });
}

// prototype の書き換えによるサーバーの自動更新(監視の間隔 + デバウンス)が落ち着くのを待ってから始める
const SETTLE_MS = 1200;
test.beforeEach(async () => {
  await resetMock();
  await new Promise((resolveSettle) => setTimeout(resolveSettle, SETTLE_MS));
});

test("同期・遷移・対応なし・倍率・一時停止", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  expect(await page.evaluate(() => fetch("/browser/runtime/runtime.js").then((response) => response.status))).toBe(200);
  expect(await page.evaluate(() => fetch("/shared/protocol.js").then((response) => response.status))).toBe(200);
  const after = page.frameLocator("#after-frame");
  const before = page.frameLocator("#before-frame");
  await enterWindow(page, "after");
  await after.locator('[data-uai-id="home.panel-button"]').click();
  await expect(after.locator('[data-uai-id="home.panel"]')).toHaveClass(/open/);
  await expect(before.locator('[data-uai-id="home.panel"]')).toHaveClass(/open/);
  await after.locator('[data-uai-id="home.settings-link"]').click();
  await expect(before.getByText("設定画面")).toBeVisible();

  await page.goto(process.env.UAI_E2E_URL as string);
  // コピーが終わる前に変更後を書き換えると、書き換えた内容がコピーされてしまうので、完了の表示を待つ(ヘルパーの中で待つ)
  await copyAfterToBefore(page);
  await expect.poll(async () => (await readFile(join(root(), ".uai", "before", "index.html"), "utf8")).includes("open-settings")).toBe(true);
  await expect(before.locator('[data-uai-id="home.panel-button"]')).toBeVisible();
  await writeFile(join(root(), ".uai", "prototype", "index.html"), `<!doctype html><html lang="ja"><head><meta charset="utf-8\"></head><body><button data-uai-id="only-after">afterのみ</button></body></html>`);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="only-after"]')).toBeVisible();
  // 再読み込み直後はランタイム(module)がまだ動いておらず、クリックが記録されないので、読み込み完了を待つ
  await expect.poll(() => page.frameLocator("#after-frame").locator("body").evaluate(() => document.readyState)).toBe("complete");
  await enterWindow(page, "after");
  await page.frameLocator("#after-frame").locator('[data-uai-id="only-after"]').click();
  await expect(page.frameLocator("#before-frame").getByText("対応なし").first()).toBeVisible({ timeout: 3000 });

  await resetMock();
  await page.reload();
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toBeVisible();
  await enterWindow(page, "after");
  await page.locator("#rate").fill("368");
  await expect(page.locator("#rate-output")).toContainText("×");
  await page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]').click();
  await expect.poll(async () => page.frameLocator("#after-frame").locator("body").evaluate(() => document.getAnimations()[0]?.playbackRate).catch(() => undefined)).toBe(0.25);
  await expect.poll(async () => page.frameLocator("#before-frame").locator("body").evaluate(() => document.getAnimations()[0]?.playbackRate).catch(() => undefined)).toBe(0.25);

  await page.locator("#pause").click();
  await page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]').click();
  await expect.poll(async () => page.frameLocator("#after-frame").locator("body").evaluate(() => document.getAnimations().every((animation) => animation.playState === "paused"))).toBe(true);
  await expect.poll(async () => Number(await page.locator("#seek").getAttribute("max"))).toBeGreaterThanOrEqual(300);
  await page.locator("#step").click();
  await expect.poll(async () => page.frameLocator("#after-frame").locator("body").evaluate(() => document.getAnimations()[0]?.currentTime)).not.toBe(0);
});

test("遷移して戻っても倍率が保たれる", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  const after = page.frameLocator("#after-frame");
  await enterWindow(page, "after");
  await page.locator("#rate").fill("368");
  await after.locator('[data-uai-id="home.settings-link"]').click();
  await expect(after.getByText("設定画面")).toBeVisible();
  await page.frameLocator("#after-frame").locator("body").evaluate(() => { location.href = "index.html"; });
  await expect(after.locator('[data-uai-id="home.panel-button"]')).toBeVisible();
  await after.locator('[data-uai-id="home.panel-button"]').click();
  await expect.poll(async () => after.locator("body").evaluate(() => document.getAnimations()[0]?.playbackRate)).toBe(0.25);
});

test("一時停止中のコマ送りで currentTime が進む", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  const after = page.frameLocator("#after-frame");
  await expect(after.locator('[data-uai-id="home.panel-button"]')).toBeVisible();
  await enterWindow(page, "after");
  await page.locator("#pause").click();
  await after.locator('[data-uai-id="home.panel-button"]').click();
  await expect.poll(async () => after.locator("body").evaluate(() => document.getAnimations().length)).toBeGreaterThan(0);
  const readTime = () => after.locator("body").evaluate(() => Number(document.getAnimations()[0]?.currentTime ?? -1));
  const beforeStep = await readTime();
  await page.locator("#step").click();
  await expect.poll(readTime).toBeGreaterThan(beforeStep);
});

test("却下のあとも prototype の変更が自動反映される", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await copyAfterToBefore(page);
  await expect(page.locator("#toast")).toContainText("変更後を変更前にコピーしました");
  await writeFile(join(root(), ".uai", "prototype", "index.html"), "<html lang=\"ja\"><body><h1>一回目</h1></body></html>");
  await expect(page.frameLocator("#after-frame").getByText("一回目")).toBeVisible({ timeout: 5000 });
  await adoptWindow(page, "before");
  await expect(page.frameLocator("#after-frame").getByText("パネルを開く")).toBeVisible({ timeout: 5000 });
  await writeFile(join(root(), ".uai", "prototype", "index.html"), "<html lang=\"ja\"><body><h1>二回目</h1></body></html>");
  await expect(page.frameLocator("#after-frame").getByText("二回目")).toBeVisible({ timeout: 5000 });
});

test("変更前フォルダを直接書き換えると変更前だけ更新される", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  // サーバーが変更前のフォルダを作り終えてから書き込む(作成中に書くと上書きされる)
  await expect(page.frameLocator("#before-frame").getByText("パネルを開く")).toBeVisible();
  await mkdir(join(root(), ".uai", "before"), { recursive: true });
  await writeFile(join(root(), ".uai", "before", "index.html"), "<html lang=\"ja\"><body><h1>変更前だけ更新</h1></body></html>");
  await expect(page.frameLocator("#before-frame").getByText("変更前だけ更新")).toBeVisible({ timeout: 5000 });
  await expect(page.frameLocator("#after-frame").getByText("変更前だけ更新")).not.toBeVisible();
});

test("端末切り替え", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator('.canvas-window[data-window="after"]').click();
  await page.locator("#window-device").selectOption("game-landscape");
  await expect(page.locator("#after-frame")).toHaveAttribute("width", "640");
  await expect(page.locator("#after-frame")).toHaveAttribute("height", "360");
  await expect(page.locator("#before-frame")).not.toHaveAttribute("width", "640");
});

test("変更前にコピー・変更前採用・変更後採用", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await copyAfterToBefore(page);
  await expect(page.locator("#toast")).toContainText("変更後を変更前にコピーしました");
  await writeFile(join(root(), ".uai", "prototype", "index.html"), "<html lang=\"ja\"><body><h1>変更済み</h1></body></html>");
  await expect(page.frameLocator("#after-frame").getByText("変更済み")).toBeVisible();
  await expect(page.frameLocator("#before-frame").getByText("変更済み")).toHaveCount(0);

  await adoptWindow(page, "before");
  await expect(page.locator("#toast")).toContainText("変更前を採用しました(移植の作業待ちに積む変更はありません)");
  await expect(page.frameLocator("#after-frame").getByText("パネルを開く")).toBeVisible({ timeout: 3000 });

  await writeFile(join(root(), ".uai", "prototype", "index.html"), "<html lang=\"ja\"><body><h1>採用後の状態</h1></body></html>");
  await expect(page.frameLocator("#after-frame").getByText("採用後の状態")).toBeVisible();
  await adoptWindow(page, "after");
  await expect(page.locator("#toast")).toContainText("変更後を採用しました");
  // 変更前の採用(初めての採用)は積まず、変更後の採用だけが積まれる
  await expect.poll(async () => JSON.parse(await readFile(join(root(), ".uai", "port-queue.json"), "utf8")).length).toBe(1);
  await expect(page.frameLocator("#before-frame").getByText("採用後の状態")).toBeVisible();
});
