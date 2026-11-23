import { test, expect, type Page } from "@playwright/test";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";
import { enterWindow } from "./helpers.js";

function root(): string { return process.env.UAI_E2E_ROOT as string; }

async function resetMock(): Promise<void> {
  await rm(join(root(), ".uai", "instructions.json"), { force: true });
  await rm(join(root(), ".uai", "canvas.json"), { force: true });
  await mkdir(join(root(), ".uai", "prototype"), { recursive: true });
  await writeFile(join(root(), ".uai", "prototype", "index.html"), `<!doctype html><html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head><body><main data-uai-id="home.screen"><header data-uai-id="home.header"><h1>ホーム</h1></header><button data-uai-id="home.settings-link">設定へ</button><button data-uai-id="home.panel-button">パネルを開く</button><div data-uai-id="home.box" class="box"></div><section data-uai-id="home.panel" class="panel">パネル</section></main></body></html>`);
  await writeFile(join(root(), ".uai", "prototype", "app.css"), `:root{--primary:#0000ff}body{margin:0}main{display:flex;flex-direction:column;padding:16px}button{padding:12px;background:var(--primary)}.box{min-height:80px;border:1px solid #999}.panel{padding:12px}`);
  await writeFile(join(root(), ".uai", "state.json"), JSON.stringify({ activeSnapshot: null }));
  await rm(join(root(), ".uai", "snapshots"), { recursive: true, force: true });
  await resetBefore(root());
}

async function framePoint(page: Page, pane: "before" | "after", id: string, yRatio = 0.5): Promise<{ x: number; y: number }> {
  const frame = page.locator(`#${pane}-frame`);
  const box = await frame.boundingBox();
  const rect = await page.frameLocator(`#${pane}-frame`).locator(`[data-uai-id="${id}"]`).evaluate((element, ratio) => {
    const value = element.getBoundingClientRect();
    return { x: value.left + value.width / 2, y: value.top + value.height * ratio };
  }, yRatio);
  if (!box) throw new Error(`${pane}ペインを取得できませんでした`);
  // iframe は端末サイズのまま transform: scale() で縮小表示されているので、iframe 内の座標に倍率を掛ける
  const cssWidth = await frame.evaluate((element: HTMLIFrameElement) => element.offsetWidth);
  const scale = box.width / cssWidth;
  return { x: box.x + rect.x * scale, y: box.y + rect.y * scale };
}

async function clickColor(page: Page, id: string, shift = false): Promise<void> {
  await page.locator("#bucket-mode").click();
  await enterWindow(page, "after");
  await page.locator("#bucket-color").evaluate((input: HTMLInputElement) => {
    input.value = "#ff0000";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const point = await framePoint(page, "after", id);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.click(point.x, point.y);
  if (shift) await page.keyboard.up("Shift");
}

// toRatio: 落とす位置(対象の高さに対する比率)。兄弟の上半分なら前へ、下半分なら後ろへ入る
async function drag(page: Page, pane: "before" | "after", fromId: string, toId: string, toRatio = 0.5): Promise<void> {
  await enterWindow(page, pane);
  const start = await framePoint(page, pane, fromId);
  const end = await framePoint(page, pane, toId, toRatio);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let index = 1; index <= 6; index += 1) {
    await page.mouse.move(start.x + (end.x - start.x) * index / 6, start.y + (end.y - start.y) * index / 6);
  }
  await page.mouse.up();
}

test.beforeEach(async () => {
  await resetMock();
  await new Promise((resolve) => setTimeout(resolve, 800));
});

test("1. バケツで要素を塗ると未対応とYAMLに編集が出る", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await clickColor(page, "home.panel-button");
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await expect(page.locator("[data-instruction-id]").getByText("未対応")).toBeVisible();
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText("kind");
  await expect(page.locator(".instruction-yaml")).toContainText("scope");
});

test("2. トークン範囲でバケツを塗る", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#bucket-mode").click();
  await page.locator("#bucket-scope").selectOption("token");
  await page.locator("#bucket-color").evaluate((input: HTMLInputElement) => {
    input.value = "#ff0000";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const point = await framePoint(page, "after", "home.panel-button");
  await page.mouse.click(point.x, point.y);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.settings-link"]')).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"token":"--primary"');
});

test("3. Shiftクリックで要素とトークン範囲を逆にする", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await clickColor(page, "home.panel-button", true);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.settings-link"]')).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"token":"--primary"');
});

test("4. スポイトは一覧を増やさず色を取り込む", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#bucket-mode").click();
  await page.locator("#bucket-eyedropper").click();
  const point = await framePoint(page, "after", "home.panel-button");
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#bucket-color")).not.toHaveValue("#000000");
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
});

test("5. V のまま窓に入ると並べ替えできる", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await enterWindow(page, "after");
  await drag(page, "after", "home.panel-button", "home.settings-link", 0.25);
  await expect.poll(async () => page.frameLocator("#after-frame").locator("main").evaluate((main) =>
    Array.from(main.children).map((item) => item.getAttribute("data-uai-id"))
  )).toEqual(["home.header", "home.panel-button", "home.settings-link", "home.box", "home.panel"]);
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText("kind");
  await expect(page.locator(".instruction-yaml")).toContainText("reorder");
});

test("移動指示を Ctrl+Z で戻し Ctrl+Y でやり直す", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await drag(page, "after", "home.panel-button", "home.settings-link", 0.25);
  const children = page.frameLocator("#after-frame").locator("main");
  const order = () => children.evaluate((main) => Array.from(main.children).map((item) => item.getAttribute("data-uai-id")));
  await expect.poll(order).toEqual(["home.header", "home.panel-button", "home.settings-link", "home.box", "home.panel"]);
  await expect(page.locator("[data-instruction-id]")).toHaveCount(1);
  await page.frameLocator("#after-frame").locator("body").evaluate((body) => { body.setAttribute("tabindex", "-1"); (body as HTMLElement).focus(); });
  await page.keyboard.press("Control+z");
  await expect.poll(order).toEqual(["home.header", "home.settings-link", "home.panel-button", "home.box", "home.panel"]);
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect.poll(order).toEqual(["home.header", "home.panel-button", "home.settings-link", "home.box", "home.panel"]);
});

test("6. Altでずらすと4pxグリッドとoffsetになる", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await enterWindow(page, "after");
  const start = await framePoint(page, "after", "home.panel-button");
  await page.keyboard.down("Alt");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let index = 1; index <= 6; index += 1) {
    await page.mouse.move(start.x + 10 * index / 6, start.y);
  }
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toHaveCSS("translate", /^(12px|8px)$/);
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"kind":"offset"');
});

test("7. 再読み込み後も仮の変更を保ち、削除で元に戻す", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await clickColor(page, "home.panel-button");
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await writeFile(join(root(), ".uai", "prototype", "app.css"), `:root{--primary:#0000ff}body{margin:0}main{display:flex;flex-direction:column;padding:16px}button{padding:12px;background:var(--primary)}.panel{padding:12px}/* reload */`);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await page.locator('[data-action="delete"]').click();
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]')).toHaveCSS("background-color", "rgb(0, 0, 255)");
});

test("8. beforeペインではバケツクリックが一覧を増やさない", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#bucket-mode").click();
  await enterWindow(page, "before");
  const point = await framePoint(page, "before", "home.panel-button");
  await page.mouse.click(point.x, point.y);
  await expect(page.frameLocator("#before-frame").getByText("変更後の画面でだけ使えます")).toBeVisible();
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
});

test("9. バケツとVで要素を動かす間は同期イベントが送られない", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.locator("#bucket-mode").click();
  const bucketPoint = await framePoint(page, "after", "home.panel-button");
  await page.mouse.click(bucketPoint.x, bucketPoint.y);
  await expect(page.frameLocator("#before-frame").locator('[data-uai-id="home.panel"]')).not.toHaveClass(/open/);

  await page.keyboard.press("Escape");
  await drag(page, "after", "home.panel-button", "home.settings-link", 0.25);
  await expect(page.frameLocator("#before-frame").locator('[data-uai-id="home.panel"]')).not.toHaveClass(/open/);
});

test("10. V でボタンをクリックしてもpanelが開かない", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await enterWindow(page, "after");
  const point = await framePoint(page, "after", "home.panel-button");
  await page.mouse.click(point.x, point.y);
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.panel"]')).not.toHaveClass(/open/);
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
});

test("11. 兄弟の上に落とすと並べ替えでreparentにならない", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await drag(page, "after", "home.panel-button", "home.settings-link", 0.25);
  await expect(page.locator("[data-instruction-id]")).toHaveCount(1);
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"kind":"reorder"');
  await expect(page.locator(".instruction-yaml")).not.toContainText('"kind":"reparent"');
});

test("12. ビューポートの端に落とすとDOMと一覧が元のまま", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await enterWindow(page, "after");
  const start = await framePoint(page, "after", "home.panel-button");
  const frame = await page.locator("#after-frame").boundingBox();
  if (!frame) throw new Error("afterペインを取得できませんでした");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let index = 1; index <= 6; index += 1) {
    await page.mouse.move(start.x + (frame.x + frame.width - 20 - start.x) * index / 6, start.y + (frame.y + frame.height - 20 - start.y) * index / 6);
  }
  await page.mouse.up();
  await expect.poll(async () => page.frameLocator("#after-frame").locator("main").evaluate((main) =>
    Array.from(main.children).map((item) => item.getAttribute("data-uai-id"))
  )).toEqual(["home.header", "home.settings-link", "home.panel-button", "home.box", "home.panel"]);
  await expect(page.locator("[data-instruction-id]")).toHaveCount(0);
});

test("13. divへ落とすとボタンが付け替えされる", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await page.frameLocator("#after-frame").locator('[data-uai-id="home.panel"]').evaluate((element) => {
    (element as HTMLElement).style.display = "none";
  });
  await page.frameLocator("#after-frame").locator('[data-uai-id="home.box"]').evaluate((element) => element.scrollIntoView());
  await drag(page, "after", "home.panel-button", "home.box");
  await expect(page.locator("[data-instruction-id]")).toHaveCount(1);
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"kind":"reparent"');
  await expect(page.locator(".instruction-yaml")).toContainText('"toParentId":"home.box"');
  await expect(page.frameLocator("#after-frame").locator('[data-uai-id="home.box"] [data-uai-id="home.panel-button"]')).toBeVisible();
  await page.locator('[data-action="yaml"]').click();
  await expect(page.locator(".instruction-yaml")).toContainText('"kind":"reparent"');
  await expect(page.locator(".instruction-yaml")).toContainText('"toParentId":"home.box"');
});
