import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

type Pane = "before" | "after";

function title(page: Page, pane: Pane) {
  return page.locator(`.canvas-window[data-window="${pane}"] .window-title`);
}

/** 窓の見出しをダブルクリックして、窓の中に入る(中の iframe を操作できるようになる) */
export async function enterWindow(page: Page, pane: Pane): Promise<void> {
  await title(page, pane).dblclick();
  await expect(page.locator("body")).toHaveAttribute("data-entered", pane);
}

export async function exitWindow(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).not.toHaveAttribute("data-entered");
}

/** 窓の見出しを右クリックして、メニューの項目を選ぶ */
export async function windowMenu(page: Page, pane: Pane, label: string): Promise<void> {
  await title(page, pane).click({ button: "right" });
  await page.getByRole("menuitem", { name: label }).click();
}

export async function adoptWindow(page: Page, pane: Pane): Promise<void> {
  await windowMenu(page, pane, "この画面でデザイン確定");
  await page.locator('[data-confirm="ok"]').click();
}

export async function copyAfterToBefore(page: Page): Promise<void> {
  await windowMenu(page, "before", "変更後の内容をここにコピー");
  await expect(page.locator("#toast")).toContainText("変更後を変更前にコピーしました");
}

/** 操作ツール(I)にする。選択ツール(V)では画面のボタンを押せないので、押すテストはこれを使う */
export async function useInteract(page: Page): Promise<void> {
  if (await page.locator("#interact-mode").getAttribute("aria-pressed") !== "true") await page.locator("#interact-mode").click();
  await expect(page.locator("#interact-mode")).toHaveAttribute("aria-pressed", "true");
}
