import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import type { Box } from "../../shared/eval-diff.js";

export async function saveFullScreenshot(page: Page, directory: string, name: string): Promise<string> {
  const file = `${name}.png`;
  await page.screenshot({ path: join(directory, file), fullPage: true });
  return file;
}

export async function saveCropPair(before: Page, after: Page, directory: string, name: string, box: Box): Promise<[string, string]> {
  const clip = limitClip(box, before.viewportSize() || { width: 412, height: 915 });
  const beforeName = `${name}-crop-before.png`;
  const afterName = `${name}-crop-after.png`;
  await before.screenshot({ path: join(directory, beforeName), clip });
  await after.screenshot({ path: join(directory, afterName), clip });
  return [beforeName, afterName];
}

export function limitClip(box: Box, viewport: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(1, 600 / Math.max(box[2], box[3], 1));
  const width = Math.max(1, Math.min(viewport.width, Math.round(box[2] * scale)));
  const height = Math.max(1, Math.min(viewport.height, Math.round(box[3] * scale)));
  const centerX = box[0] + box[2] / 2;
  const centerY = box[1] + box[3] / 2;
  const x = Math.max(0, Math.min(viewport.width - width, Math.round(centerX - width / 2)));
  const y = Math.max(0, Math.min(viewport.height - height, Math.round(centerY - height / 2)));
  return { x, y, width, height };
}

export async function removeCrop(directory: string, captureName: string): Promise<void> {
  await Promise.all(["before", "after"].map((pane) => rm(join(directory, `${captureName}-crop-${pane}.png`), { force: true })));
}

export async function readImage(directory: string, filename: string): Promise<Buffer> {
  return readFile(join(directory, filename));
}
