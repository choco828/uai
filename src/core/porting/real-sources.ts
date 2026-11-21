import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import type { DevicePreset } from "../devices.js";
import { DEVICES } from "../devices.js";

export type AndroidCapture = () => Promise<Buffer>;
const runFile = promisify(execFile);

export async function captureAndroid(): Promise<Buffer> {
  const adb = await findAdb();
  if (!adb) throw new Error("adb が見つかりません");
  try {
    const result = await runFile(adb, ["exec-out", "screencap", "-p"], { encoding: "buffer" as BufferEncoding, maxBuffer: 64 * 1024 * 1024 });
    return Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout);
  } catch (cause) {
    const detail = cause && typeof cause === "object" && "stderr" in cause ? String(cause.stderr) : "";
    if (/no devices|device .* not found|no permissions|unauthorized|offline/i.test(detail)) throw new Error("Android 端末が接続されていません");
    throw new Error(`Android 画面を取得できませんでした: ${detail.trim() || errorMessage(cause)}`);
  }
}

export async function findAdb(): Promise<string | null> {
  const platformTools = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Android", "Sdk") : undefined]
    .filter((value): value is string => Boolean(value));
  const names = process.platform === "win32" ? ["adb.exe", "adb"] : ["adb"];
  const candidates = platformTools.flatMap((home) => names.map((name) => join(home, "platform-tools", name)));
  for (const directory of (process.env.PATH || "").split(delimiter).filter(Boolean)) candidates.push(...names.map((name) => join(directory, name)));
  for (const candidate of candidates) if (await exists(candidate)) return candidate;
  return null;
}

export async function readRealImage(root: string, imagePath: string | undefined): Promise<Buffer> {
  if (!imagePath) throw new Error("imagePath を指定してください");
  const path = resolve(root, imagePath);
  try { return await readFile(path); }
  catch { throw new Error(`実機画像を読み込めません: ${imagePath}`); }
}

export async function captureUrl(url: string, device: DevicePreset): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: 1 });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15_000 });
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((resolveReady) => setTimeout(resolveReady, 2500))]));
    return await page.screenshot({ fullPage: false });
  } catch (cause) { throw new Error(`実アプリの画面を取得できませんでした: ${errorMessage(cause)}`); }
  finally { await browser.close(); }
}

export function resolveDevice(deviceId?: string): DevicePreset {
  const selected = DEVICES.find((item) => item.id === deviceId);
  if (deviceId && !selected) throw new Error(`端末プリセットが見つかりません: ${deviceId}`);
  return selected || DEVICES.find((item) => item.id === "pixel8") || DEVICES[0];
}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true; }
  catch { return false; }
}

function errorMessage(cause: unknown): string { return cause instanceof Error ? cause.message : String(cause); }
