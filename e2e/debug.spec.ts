import { test, expect, type Page } from "@playwright/test";
import { rm, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";

const root = process.env.UAI_E2E_ROOT as string;

test.beforeEach(async ({ page }) => {
  await rm(join(root, ".uai", "debug-values.json"), { force: true });
  await writeFile(join(root, ".uai", "prototype", "index.html"), `<!doctype html><html><head><meta charset="utf-8"></head><body>
<div id="box" data-uai-id="debug.box">箱</div>
<script>
let hits = 0;
uai.panel("テスト").button("叩く", () => { hits++; document.querySelector("#box").textContent = "叩いた" + hits; })
  .slider("幅", { min: 10, max: 200, value: 50, unit: "px" }, (v) => { document.querySelector("#box").style.width = v + "px"; });
</script>
</body></html>`);
  await resetBefore(root);
  await new Promise((resolve) => setTimeout(resolve, 500));
  await page.goto(process.env.UAI_E2E_URL as string);
  await expect(page.getByText("テスト", { exact: true }).first()).toBeVisible();
});

async function widths(page: Page): Promise<number[]> {
  return Promise.all(["before", "after"].map(async (pane) => {
    const frame = page.locator(`#${pane}-frame`);
    return frame.evaluate((element: HTMLIFrameElement) => Number.parseFloat((element.contentDocument?.querySelector("#box") as HTMLElement)?.style.width || "0"));
  }));
}

test("ボタンとスライダーが左右のペインで動作し値を保存する", async ({ page }) => {
  const panel = page.locator(".debug-window").filter({ hasText: "テスト" });
  await panel.getByRole("button", { name: "叩く", exact: true }).click();
  await expect.poll(async () => Promise.all(["before", "after"].map((pane) => page.frameLocator(`#${pane}-frame`).locator("#box").textContent()))).toEqual(["叩いた1", "叩いた1"]);

  const range = panel.locator('input[type="range"]');
  await range.evaluate((element: HTMLInputElement) => {
    element.value = "80";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => widths(page)).toEqual([80, 80]);
  await expect.poll(async () => {
    try {
      const text = await readFile(join(root, ".uai", "debug-values.json"), "utf8");
      return JSON.parse(text).テスト.幅.after;
    } catch { return null; }
  }).toBe(80);
});

test("連動を切ると変更後だけを変更できる", async ({ page }) => {
  const panel = page.locator(".debug-window").filter({ hasText: "テスト" });
  await panel.getByRole("button", { name: "左右を連動" }).click();
  const ranges = panel.locator('input[type="range"]');
  await expect(ranges).toHaveCount(2);
  await ranges.nth(1).evaluate((element: HTMLInputElement) => {
    element.value = "120";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => widths(page)).toEqual([50, 120]);
});

test("最小化と再表示ができる", async ({ page }) => {
  const panel = page.locator(".debug-window").filter({ hasText: "テスト" });
  await panel.getByRole("button", { name: "最小化" }).click();
  await expect(panel).toBeHidden();
  const chip = page.locator("#debug-dock").getByRole("button", { name: "テスト" });
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(panel).toBeVisible();
});

test("iframe再読み込み後に保存値が復元される", async ({ page }) => {
  const panel = page.locator(".debug-window").filter({ hasText: "テスト" });
  await panel.locator('input[type="range"]').evaluate((element: HTMLInputElement) => {
    element.value = "90";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => widths(page)).toEqual([90, 90]);
  await expect.poll(async () => {
    try { return JSON.parse(await readFile(join(root, ".uai", "debug-values.json"), "utf8")).テスト.幅.after; } catch { return null; }
  }).toBe(90);
  await page.reload();
  await expect(page.locator(".debug-window").filter({ hasText: "テスト" }).locator('input[type="range"]')).toHaveValue("90");
  await expect.poll(() => widths(page)).toEqual([90, 90]);
});

test("デバッグ窓は右下のつまみで小さくでき、開き直しても大きさを覚えている", async ({ page }) => {
  const panel = page.locator(".debug-window").filter({ hasText: "テスト" });
  const box = await panel.boundingBox();
  if (!box) throw new Error("デバッグ窓が見えない");
  await page.mouse.move(box.x + box.width - 3, box.y + box.height - 3);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())?.width ?? 0).toBeLessThan(box.width - 50);
  const small = await panel.boundingBox();
  await page.waitForTimeout(500);
  await page.reload();
  const again = page.locator(".debug-window").filter({ hasText: "テスト" });
  await expect(again).toBeVisible();
  await expect.poll(async () => Math.round((await again.boundingBox())?.width ?? 0)).toBe(Math.round(small?.width ?? 0));
});
