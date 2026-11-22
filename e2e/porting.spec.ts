import { test, expect } from "@playwright/test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { adoptWindow } from "./helpers.js";

const root = process.env.UAI_E2E_ROOT as string;

test("採用の差分を表示し、移植済みにできる", async ({ page, request }) => {
  await writeFile(join(root, ".uai", "port-queue.json"), "[]\n");
  await page.goto(process.env.UAI_E2E_URL as string);
  const base = process.env.UAI_E2E_URL as string;
  const snapshot = await request.post(new URL("/api/copy-to-before", base).toString());
  expect(snapshot.ok()).toBe(true);
  const prototypeFile = join(root, ".uai", "prototype", "index.html");
  const original = await readFile(prototypeFile, "utf8");
  await writeFile(prototypeFile, `${original}\n<!-- adopted edit -->`);
  await adoptWindow(page, "after");
  await expect(page.locator("#port-queue-count")).toHaveAttribute("data-count", "1");
  await page.locator("#port-queue-count").click();
  await expect(page.locator("#port-queue-popover")).toContainText("index.html");
  const queue = await request.get(new URL("/api/port-queue", base).toString());
  const [entry] = await queue.json() as Array<{ id: string }>;
  const marked = await request.post(new URL(`/api/port-queue/${encodeURIComponent(entry.id)}/ported`, base).toString(), { data: { note: "移植済み" } });
  expect(marked.ok()).toBe(true);
  await expect(page.locator("#port-queue-count")).toHaveAttribute("data-count", "0");
});
