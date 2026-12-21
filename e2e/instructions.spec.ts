import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";

function root(): string {
  return process.env.UAI_E2E_ROOT as string;
}

async function resetMock(): Promise<void> {
  await rm(join(root(), ".uai", "canvas.json"), { force: true });
  await rm(join(root(), ".uai", "instructions.json"), { force: true });
  await mkdir(join(root(), ".uai", "prototype"), { recursive: true });
  await writeFile(join(root(), ".uai", "prototype", "index.html"), `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head>
<body><main data-uai-id="home.screen" data-uai-target="HomeScreen">
<header data-uai-id="home.header" data-uai-target="HomeScreen/Header"><h1>ホーム</h1></header>
<button id="open-settings" data-uai-id="home.settings-link">設定へ</button>
<button id="panel-button" data-uai-id="home.panel-button">パネルを開く</button>
<section id="panel" class="panel" data-uai-id="home.panel">パネル</section>
</main><script>
document.querySelector("#panel-button").onclick=()=>document.querySelector("#panel").classList.toggle("open");
document.querySelector("#open-settings").onclick=()=>location.href="settings.html";
</script></body></html>`);
  await writeFile(join(root(), ".uai", "prototype", "app.css"), `body{margin:0;font-family:sans-serif}main{padding:16px}header{height:64px}button{padding:12px}#panel{max-height:0;overflow:hidden;transition:max-height 300ms ease}.panel.open{max-height:200px}`);
  await writeFile(join(root(), ".uai", "prototype", "settings.html"), "<html lang=\"ja\"><head><meta charset=\"utf-8\"></head><body><h1>設定画面</h1></body></html>");
  await writeFile(join(root(), ".uai", "state.json"), JSON.stringify({ activeSnapshot: null }));
  await rm(join(root(), ".uai", "snapshots"), { recursive: true, force: true });
  await resetBefore(root());
}

async function selectHeader(page: Page): Promise<void> {
  await page.locator("#select-mode").click();
  const frame = page.frameLocator("#after-frame");
  await expect(frame.locator('[data-uai-id="home.header"]')).toBeVisible();
  const frameBox = await page.locator("#after-frame").boundingBox();
  if (!frameBox) throw new Error("after ペインを取得できませんでした");
  const rect = await frame.locator('[data-uai-id="home.header"]').evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
  });
  const cssWidth = await frame.locator("html").evaluate(() => window.innerWidth);
  const scale = frameBox.width / cssWidth;
  await page.mouse.move(frameBox.x + rect.left * scale, frameBox.y + rect.top * scale);
  await page.mouse.down();
  await page.mouse.move(frameBox.x + rect.right * scale, frameBox.y + rect.bottom * scale);
  await page.mouse.up();
}

async function addHeaderDraft(page: Page, comment = "余白を詰める"): Promise<void> {
  await selectHeader(page);
  await expect(page.locator("#instructions-panel")).toBeVisible();
  await expect(page.locator("#instructions-panel")).toContainText("home.header");
  await page.locator("#instruction-comment").fill(comment);
  await expect(page.locator("#instruction-add")).toBeEnabled();
  await page.locator("#instruction-add").click();
  await expect(page.locator("[data-instruction-id]")).toHaveCount(1);
}

// prototype の書き換えによるサーバーの自動更新(監視の間隔 + デバウンス)が落ち着くのを待ってから始める
const SETTLE_MS = 1200;
test.beforeEach(async () => {
  await resetMock();
  await new Promise((resolveSettle) => setTimeout(resolveSettle, SETTLE_MS));
});

test("1. 範囲指定で指示を追加しYAMLを開く", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await addHeaderDraft(page, "余白を詰める");
  await expect(page.locator("[data-instruction-id]").getByText("未対応")).toBeVisible();
  await page.locator("[data-instruction-id] [data-action=\"yaml\"]").click();
  await expect(page.locator(".instruction-yaml")).toContainText("home.header");
  await expect(page.locator(".instruction-yaml")).toContainText("余白を詰める");
});

test("2. 範囲指定中のクリックはモックと同期に届かない", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#select-mode").click();
  const after = page.frameLocator("#after-frame");
  const before = page.frameLocator("#before-frame");
  await expect(after.locator("[data-uai-select-overlay]")).toBeVisible();
  const button = after.locator('[data-uai-id="home.panel-button"]');
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  if (!box) throw new Error("panel-button を取得できませんでした");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator("#instructions-panel")).toBeVisible();
  await expect(page.locator("#instructions-panel")).toContainText("home.panel-button");
  await expect(after.locator('[data-uai-id="home.panel"]')).not.toHaveClass(/open/);
  await expect(before.locator('[data-uai-id="home.panel"]')).not.toHaveClass(/open/);
});

test("3. Escで範囲指定モードを解除する", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#select-mode").click();
  await expect(page.locator("#select-mode")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#select-mode")).toHaveAttribute("aria-pressed", "false");
});

test("4. 追加した時点でpendingになり、一覧をコピーできる", async ({ page, context }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  const origin = new URL(process.env.UAI_E2E_URL as string).origin;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await addHeaderDraft(page);
  await expect(page.locator("#fix")).toHaveCount(0);
  await expect(page.locator("#send-drafts")).toHaveCount(0);
  const file = await import("node:fs/promises").then(({ readFile }) => readFile(join(root(), ".uai", "instructions.json"), "utf8"));
  const instructions = JSON.parse(file) as Array<{ status: string }>;
  expect(instructions[0].status).toBe("pending");
  await page.locator("#copy-all").click();
  await expect(page.locator("#toast")).toContainText("すべてコピーしました");
  await expect(page.locator("#copy-all")).toHaveText("コピーしました");
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain("home.header");
  await page.locator('[data-instruction-id] [data-action="copy"]').click();
  await expect(page.locator("#toast")).toContainText("コピーしました");
  await expect(page.locator('[data-instruction-id] [data-action="copy"]')).toHaveText("コピーしました");
});

test("5. PATCHで対応済みにして一覧が自動更新される", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await addHeaderDraft(page);
  await expect(page.locator("[data-instruction-id] .status-badge")).toContainText("未対応");
  const id = await page.locator("[data-instruction-id]").getAttribute("data-instruction-id");
  if (!id) throw new Error("指示IDを取得できませんでした");
  const result = await page.evaluate(async (instructionId) => {
    const response = await fetch(`/api/instructions/${instructionId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "done" })
    });
    return response.ok;
  }, id);
  expect(result).toBe(true);
  await expect(page.locator("[data-instruction-id] .status-badge")).toContainText("対応済み");
});

test("6. 行へマウスを乗せると要素が強調される", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await addHeaderDraft(page);
  await page.locator("[data-instruction-id]").hover();
  await expect(page.frameLocator("#after-frame").locator("[data-uai-highlight]")).toBeVisible();
});

test("7. 範囲指定モードを維持したままsettingsへ遷移する", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#select-mode").click();
  await expect(page.locator("#select-mode")).toHaveAttribute("aria-pressed", "true");
  await page.frameLocator("#after-frame").locator("body").evaluate(() => {
    try { location.href = "settings.html"; } catch {}
  }).catch(() => undefined);
  await expect(page.frameLocator("#after-frame").getByText("設定画面")).toBeVisible();
  await expect(page.locator("#select-mode")).toHaveAttribute("aria-pressed", "true");
  await expect(page.frameLocator("#after-frame").locator("[data-uai-select-overlay]")).toBeVisible();
});
