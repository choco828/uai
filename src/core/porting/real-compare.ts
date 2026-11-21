import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { chromium, type Page } from "playwright";
import { openProject } from "../../commands/open.js";
import { loadConfig } from "../config.js";
import { getPaths } from "../paths.js";
import { collectState } from "../evaluation/collect.js";
import { captureAndroid, captureUrl, readRealImage, resolveDevice, type AndroidCapture } from "./real-sources.js";
import type { RealCompareInput, RealReport } from "./types.js";

interface BrowserCompareInput {
  mock: string; real: string; crop: { top: number; bottom: number }; elements: Array<{ id: string; target?: string; box: [number, number, number, number] }>;
  cropPairs: number; baseUrl: string;
}
interface BrowserCompareResult {
  width: number; height: number; differenceRate: number; aspectWarning: boolean;
  real: string; mock: string; diff: string;
  regions: Array<{ box: [number, number, number, number]; differenceRate: number; elements: Array<{ id: string; target?: string; overlap: number }>; mock?: string; real?: string }>;
}
interface BrowserHelpers { loadImage: string; makeCanvas: string; cellArea: string; describeRegion: string; addCrops: string }

export async function compareReal(root: string, input: RealCompareInput, dependencies: { captureAndroid?: AndroidCapture } = {}): Promise<RealReport> {
  validateInput(input);
  const config = await loadConfig(root);
  const device = resolveDevice(input.device || config.defaultDevice);
  const mock = await captureMock(root, input.screen, device.width, device.height);
  const real = await captureReal(root, input, device, dependencies.captureAndroid || captureAndroid);
  const comparison = await compareBuffers(mock.png, real, input.crop, mock.elements, config.evaluation.level1MaxPairs, mock.baseUrl);
  const { id, directory } = await allocateReportDirectory(root, new Date());
  const report: RealReport = {
    id, createdAt: new Date().toISOString(), screen: input.screen, source: input.source, device: device.id,
    differenceRate: comparison.differenceRate, aspectWarning: comparison.aspectWarning,
    regions: comparison.regions.map((item, index) => ({
      box: item.box, differenceRate: item.differenceRate, elements: item.elements,
      ...(item.mock && item.real ? { mockImage: `region-${index + 1}-mock.png`, realImage: `region-${index + 1}-real.png` } : {})
    })),
    images: { real: "real.png", mock: "mock.png", diff: "diff.png" }
  };
  await saveComparison(directory, comparison, report);
  await pruneReports(join(getPaths(root).uai, "reports"), 20);
  return report;
}

async function captureMock(root: string, screen: string, width: number, height: number): Promise<{ png: Buffer; elements: BrowserCompareInput["elements"]; baseUrl: string }> {
  const { url } = await openProject(root, true);
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const path = screen.replace(/^[/\\]+/, "").split("/").map(encodeURIComponent).join("/");
    await page.goto(`${new URL(url).origin}/pane/after/${path}`, { waitUntil: "domcontentloaded", timeout: 15_000 });
    await settle(page);
    const state = await collectState(page);
    return { png: await page.screenshot({ fullPage: false }), elements: state.elements.map((item) => ({ id: item.id, target: item.target, box: item.box })), baseUrl: url };
  } finally { await browser.close(); }
}

async function captureReal(root: string, input: RealCompareInput, device: ReturnType<typeof resolveDevice>, android: AndroidCapture): Promise<Buffer> {
  if (input.source === "image") return readRealImage(root, input.imagePath);
  if (input.source === "android") return android();
  if (!input.url) throw new Error("source=url のとき url を指定してください");
  return captureUrl(input.url, device);
}

async function compareBuffers(mock: Buffer, real: Buffer, crop: RealCompareInput["crop"], elements: BrowserCompareInput["elements"], cropPairs: number, baseUrl: string): Promise<BrowserCompareResult> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.setContent("<!doctype html><html><head></head><body></body></html>");
    const input: BrowserCompareInput = { mock: pngDataUrl(mock), real: imageDataUrl(real), crop: { top: Math.max(0, crop?.top || 0), bottom: Math.max(0, crop?.bottom || 0) }, elements, cropPairs, baseUrl };
    const helpers: BrowserHelpers = { loadImage: loadImageHelper.toString(), makeCanvas: makeCanvasHelper.toString(), cellArea: cellAreaHelper.toString(), describeRegion: describeRegionHelper.toString(), addCrops: addCropsHelper.toString() };
    return await page.evaluate(async ({ source, input: value, helpers }) => {
      const compare = new Function(`return (${source})`)() as (input: BrowserCompareInput, helpers: BrowserHelpers) => Promise<BrowserCompareResult>;
      return compare(value, helpers);
    }, { source: compareImagesInBrowser.toString(), input, helpers });
  } finally { await browser.close(); }
}

async function compareImagesInBrowser(input: BrowserCompareInput, helperSources: BrowserHelpers): Promise<BrowserCompareResult> {
  const invoke = (source: string) => new Function(`return (${source})`)();
  const loadImage = invoke(helperSources.loadImage) as typeof loadImageHelper;
  const makeCanvas = invoke(helperSources.makeCanvas) as typeof makeCanvasHelper;
  const cellArea = invoke(helperSources.cellArea) as typeof cellAreaHelper;
  const describeRegion = invoke(helperSources.describeRegion) as typeof describeRegionHelper;
  const addCrops = invoke(helperSources.addCrops) as typeof addCropsHelper;
  const dynamicImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{ gridRegions: (cells: boolean[], cols: number, rows: number, limit?: number) => Array<{ x: number; y: number; width: number; height: number; cells: number[] }> }>;
  const { gridRegions } = await dynamicImport(new URL("/shared/real-diff.js", input.baseUrl).href);
  const [mockImage, realImage] = await Promise.all([loadImage(input.mock), loadImage(input.real)]);
  const mock = makeCanvas(mockImage.width, mockImage.height); const mockContext = mock.getContext("2d")!;
  mockContext.drawImage(mockImage, 0, 0);
  const real = makeCanvas(mock.width, mock.height); const realContext = real.getContext("2d")!;
  const top = Math.min(Math.max(0, realImage.height - 1), input.crop.top);
  const bottom = Math.min(Math.max(0, input.crop.bottom), realImage.height - top - 1);
  const sourceHeight = realImage.height - top - bottom;
  const scaledHeight = mock.width * sourceHeight / realImage.width;
  const aspectWarning = Math.abs(realImage.width / sourceHeight - mock.width / mock.height) / (mock.width / mock.height) > 0.03;
  realContext.drawImage(realImage, 0, top, realImage.width, sourceHeight, 0, 0, mock.width, scaledHeight);
  const mockData = mockContext.getImageData(0, 0, mock.width, mock.height); const realData = realContext.getImageData(0, 0, mock.width, mock.height);
  const diffCanvas = makeCanvas(mock.width, mock.height); diffCanvas.getContext("2d")!.drawImage(mock, 0, 0);
  const overlay = makeCanvas(mock.width, mock.height); const overlayContext = overlay.getContext("2d")!; const overlayData = overlayContext.createImageData(mock.width, mock.height);
  const grid = new Uint32Array(Math.ceil(mock.width / 16) * Math.ceil(mock.height / 16)); let changed = 0;
  for (let pixel = 0; pixel < mock.width * mock.height; pixel += 1) {
    const offset = pixel * 4; const different = realData.data[offset + 3] < 250 || Math.max(Math.abs(mockData.data[offset] - realData.data[offset]), Math.abs(mockData.data[offset + 1] - realData.data[offset + 1]), Math.abs(mockData.data[offset + 2] - realData.data[offset + 2])) > 40;
    if (!different) continue;
    changed += 1; const x = pixel % mock.width; const y = Math.floor(pixel / mock.width); grid[Math.floor(y / 16) * Math.ceil(mock.width / 16) + Math.floor(x / 16)] += 1;
    overlayData.data[offset] = 255; overlayData.data[offset + 3] = 135;
  }
  overlayContext.putImageData(overlayData, 0, 0); diffCanvas.getContext("2d")!.drawImage(overlay, 0, 0);
  const cols = Math.ceil(mock.width / 16); const rows = Math.ceil(mock.height / 16);
  const mask = Array.from(grid, (amount, index) => amount / cellArea(index, cols, mock.width, mock.height) > 0.2);
  const regions = gridRegions(mask, cols, rows, 10).map((region) => describeRegion(region, grid, cols, mock, real, input.elements));
  for (let index = 0; index < regions.length && index < input.cropPairs; index += 1) addCrops(regions[index], mock, real);
  return { width: mock.width, height: mock.height, differenceRate: changed / (mock.width * mock.height), aspectWarning, real: real.toDataURL(), mock: mock.toDataURL(), diff: diffCanvas.toDataURL(), regions };
}

function describeRegionHelper(region: { x: number; y: number; width: number; height: number; cells: number[] }, grid: Uint32Array, cols: number, mock: HTMLCanvasElement, real: HTMLCanvasElement, elements: BrowserCompareInput["elements"]) {
  const box: [number, number, number, number] = [region.x * 16, region.y * 16, Math.min(region.width * 16, mock.width - region.x * 16), Math.min(region.height * 16, mock.height - region.y * 16)];
  const pixelCount = region.cells.reduce((sum, index) => sum + grid[index], 0);
  const area = box[2] * box[3];
  const nearby = elements.map((element) => {
    const overlap = Math.max(0, Math.min(box[0] + box[2], element.box[0] + element.box[2]) - Math.max(box[0], element.box[0])) * Math.max(0, Math.min(box[1] + box[3], element.box[1] + element.box[3]) - Math.max(box[1], element.box[1]));
    return { id: element.id, target: element.target, overlap };
  }).filter((item) => item.overlap > 0).sort((a, b) => b.overlap - a.overlap).slice(0, 3);
  return { box, differenceRate: area ? pixelCount / area : 0, elements: nearby, mock: "", real: "" };
}

function addCropsHelper(region: { box: [number, number, number, number]; mock: string; real: string }, mock: HTMLCanvasElement, real: HTMLCanvasElement): void {
  const make = (width: number, height: number) => { const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; return canvas; };
  const [x, y, width, height] = region.box; const mockCrop = make(width, height); const realCrop = make(width, height);
  mockCrop.getContext("2d")!.drawImage(mock, x, y, width, height, 0, 0, width, height);
  realCrop.getContext("2d")!.drawImage(real, x, y, width, height, 0, 0, width, height);
  region.mock = mockCrop.toDataURL(); region.real = realCrop.toDataURL();
}

function cellAreaHelper(index: number, cols: number, width: number, height: number): number {
  const x = index % cols * 16; const y = Math.floor(index / cols) * 16;
  return Math.min(16, width - x) * Math.min(16, height - y);
}

function makeCanvasHelper(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; return canvas;
}

function loadImageHelper(source: string): Promise<HTMLImageElement> {
  return new Promise((resolveImage, reject) => { const image = new Image(); image.onload = () => resolveImage(image); image.onerror = () => reject(new Error("画像を読み込めません")); image.src = source; });
}

async function saveComparison(directory: string, result: BrowserCompareResult, report: RealReport): Promise<void> {
  const images = ["real", "mock", "diff"] as const;
  await Promise.all(images.map((name) => writeImage(directory, report.images[name], result[name])));
  for (let index = 0; index < report.regions.length; index += 1) {
    const region = report.regions[index]; const details = result.regions[index];
    if (region.mockImage && details.mock && details.real) await Promise.all([writeImage(directory, region.mockImage, details.mock), writeImage(directory, region.realImage!, details.real)]);
  }
  await writeFile(join(directory, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

async function writeImage(directory: string, filename: string, url: string): Promise<void> {
  await writeFile(join(directory, filename), Buffer.from(url.split(",")[1], "base64"));
}

function pngDataUrl(buffer: Buffer): string { return `data:image/png;base64,${buffer.toString("base64")}`; }

function imageDataUrl(buffer: Buffer): string {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return pngDataUrl(buffer);
  if (buffer[0] === 255 && buffer[1] === 216) return `data:image/jpeg;base64,${buffer.toString("base64")}`;
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return `data:image/webp;base64,${buffer.toString("base64")}`;
  if (/^GIF8[79]a/.test(buffer.toString("ascii", 0, 6))) return `data:image/gif;base64,${buffer.toString("base64")}`;
  if (buffer.toString("ascii", 0, 2) === "BM") return `data:image/bmp;base64,${buffer.toString("base64")}`;
  if (buffer.toString("ascii", 0, 4) === "II*\0" || buffer.toString("ascii", 0, 4) === "MM\0*") return `data:image/tiff;base64,${buffer.toString("base64")}`;
  if (buffer.toString("ascii", 4, 12).includes("ftypavif")) return `data:image/avif;base64,${buffer.toString("base64")}`;
  if (/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(buffer.toString("utf8", 0, 512))) return `data:image/svg+xml;base64,${buffer.toString("base64")}`;
  throw new Error("ブラウザーで読み込める画像ファイルを指定してください");
}

function validateInput(input: RealCompareInput): void {
  if (!input.screen || isAbsolute(input.screen) || input.screen.split(/[\\/]/).includes("..")) throw new Error("screen は prototype 内の相対パスで指定してください");
  if (input.source === "image" && !input.imagePath) throw new Error("imagePath を指定してください");
  if (input.source === "url" && !input.url) throw new Error("source=url のとき url を指定してください");
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((resolveReady) => setTimeout(resolveReady, 2500))]));
  await page.waitForFunction(() => document.getAnimations().every((item) => item.playState === "finished" || item.playState === "idle"), null, { timeout: 2500 }).catch(() => undefined);
}

function realReportId(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `real-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

async function allocateReportDirectory(root: string, date: Date): Promise<{ id: string; directory: string }> {
  const reports = join(getPaths(root).uai, "reports");
  await mkdir(reports, { recursive: true });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const id = realReportId(new Date(date.getTime() + attempt * 1000));
    const directory = join(reports, id);
    try { await mkdir(directory); return { id, directory }; }
    catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause; }
  }
  throw new Error("実機比較レポートの保存先を確保できませんでした");
}

async function pruneReports(directory: string, maximum: number): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const reports = await Promise.all(entries.filter((entry) => entry.isDirectory()).map(async (entry) => ({ name: entry.name, time: (await stat(join(directory, entry.name))).mtimeMs })));
  reports.sort((a, b) => a.time - b.time);
  await Promise.all(reports.slice(0, Math.max(0, reports.length - maximum)).map((item) => rm(join(directory, item.name), { recursive: true, force: true })));
}
