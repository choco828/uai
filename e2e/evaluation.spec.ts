import { test, expect } from "@playwright/test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { resetBefore } from "./reset-before.js";
import { enterWindow } from "./helpers.js";

function root(): string { return process.env.UAI_E2E_ROOT as string; }

async function resetMock(): Promise<void> {
  await rm(join(root(), ".uai", "canvas.json"), { force: true });
  await rm(join(root(), ".uai", "scenarios"), { recursive: true, force: true });
  await mkdir(join(root(), ".uai", "prototype"), { recursive: true });
  await writeFile(join(root(), ".uai", "prototype", "index.html"), `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><link rel="stylesheet" href="app.css"></head>
<body><main data-uai-id="home.screen"><h1>ホーム</h1><button data-uai-id="home.panel-button">パネルを開く</button><section data-uai-id="home.panel">パネル</section></main>
<script>document.querySelector("button").onclick=()=>document.querySelector("section").classList.toggle("open")</script></body></html>`);
  await writeFile(join(root(), ".uai", "prototype", "app.css"), "body{font-family:sans-serif}button{min-height:48px}.open{color:green}");
  await writeFile(join(root(), ".uai", "state.json"), JSON.stringify({ activeSnapshot: null }));
  await rm(join(root(), ".uai", "snapshots"), { recursive: true, force: true });
  await resetBefore(root());
}

const SETTLE_MS = 1200;

test.beforeEach(async () => {
  await resetMock();
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
});

test("API でシナリオを保存して評価レポートを表示する", async ({ page }) => {
  const response = await fetch(`${process.env.UAI_E2E_URL}api/scenarios`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "panel", yaml: "name: panel\nstart: index.html\nsteps:\n  - click: home.panel-button\n  - capture: opened\n" })
  });
  expect(response.ok).toBe(true);
  await page.goto(process.env.UAI_E2E_URL as string);
  await expect(page.locator("#scenario-select")).toHaveValue("panel");
  await page.locator("#evaluate").click();
  await expect(page.locator("#report-panel")).toBeVisible();
  await expect(page.locator(".report-capture h3")).toContainText("opened");
  await expect(page.locator(".report-images img")).toHaveCount(2);
});

test("記録を止めてクリックと capture をシナリオ保存する", async ({ page }) => {
  await page.goto(process.env.UAI_E2E_URL as string);
  await enterWindow(page, "after");
  await page.locator("#record").click();
  await expect(page.locator("#record")).toHaveAttribute("aria-label", "記録を止める");
  await page.frameLocator("#after-frame").locator('[data-uai-id="home.panel-button"]').click();
  await page.locator("#record-capture").click();
  await page.locator("#record").click();
  await page.locator("#record-name").fill("recorded-flow");
  await page.locator("#record-save").click();
  await expect.poll(async () => {
    try { return await readFile(join(root(), ".uai", "scenarios", "recorded-flow.yaml"), "utf8"); }
    catch { return ""; }
  }).toContain("home.panel-button");
  const yaml = await readFile(join(root(), ".uai", "scenarios", "recorded-flow.yaml"), "utf8");
  expect(yaml).toContain("capture-1");
  expect(yaml).toContain("click:");
});
