import { mkdir, readdir, readFile, rm, stat, writeFile, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { openProject } from "../../commands/open.js";
import { loadConfig } from "../config.js";
import { getPaths } from "../paths.js";
import { DEVICES } from "../devices.js";
import { parseScenario, type Scenario, type Step } from "../../shared/scenario.js";
import { diffStates } from "../../shared/eval-diff.js";
import { collectState } from "./collect.js";
import { removeCrop, saveCropPair, saveFullScreenshot } from "./images.js";
import type { CaptureReport, Report } from "./types.js";

const MAX_DURATION_MS = 60_000;

export async function runEvaluation(root: string, scenarioName: string, options: { level?: 0 | 1 | 2 } = {}): Promise<Report> {
  const started = Date.now();
  const config = await loadConfig(root);
  const scenario = await readScenario(root, scenarioName);
  const device = DEVICES.find((item) => item.id === (scenario.device || config.defaultDevice)) || DEVICES[0];
  const id = reportId(scenario.name, new Date());
  const level = options.level ?? 0;
  const directory = join(getPaths(root).uai, "reports", id);
  await mkdir(directory, { recursive: true });
  const report: Report = { id, scenario: scenario.name, createdAt: new Date().toISOString(), device: device.id, level, captures: [], missing: [], timedOut: false };
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    const { url } = await openProject(root, true);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: 1 });
    const before = await context.newPage();
    const after = await context.newPage();
    await navigatePair(before, after, url, scenario.start, remaining(started));
    for (let index = 0; index < scenario.steps.length; index += 1) {
      if (remaining(started) <= 0) { report.timedOut = true; break; }
      const step = scenario.steps[index];
      if ("capture" in step) await capture(report, step.capture, before, after, directory);
      else await performStep(step, index + 1, before, after, url, report, started);
    }
    if (remaining(started) <= 0) report.timedOut = true;
    await selectCrops(report, before, after, directory, config.evaluation.level1MaxPairs, level);
  } catch (cause) {
    if (remaining(started) <= 0) report.timedOut = true;
    else throw cause;
  } finally {
    await browser?.close();
  }
  await saveReport(root, report);
  return report;
}

export async function readScenario(root: string, name: string): Promise<Scenario> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) throw new Error("シナリオ名が正しくありません");
  const file = join(getPaths(root).uai, "scenarios", `${name}.yaml`);
  try { return parseScenario(await readFile(file, "utf8")); }
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`シナリオが見つかりません: ${name}`);
    throw cause;
  }
}

async function performStep(step: Step, index: number, before: Page, after: Page, baseUrl: string, report: Report, started: number): Promise<void> {
  if ("wait" in step) {
    const delay = Math.min(step.wait, remaining(started));
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    return;
  }
  if ("navigate" in step) {
    await navigatePair(before, after, baseUrl, step.navigate, remaining(started));
    return;
  }
  if ("scroll" in step) {
    await Promise.all([before, after].map((page, paneIndex) => scrollPage(page, step.scroll.id, step.scroll.top, paneIndex === 0 ? "before" : "after", index, report)));
    return;
  }
  if ("key" in step) {
    await Promise.all([before.keyboard.press(step.key).catch(() => undefined), after.keyboard.press(step.key).catch(() => undefined)]);
    return;
  }
  if ("click" in step) {
    const action = (locator: ReturnType<Page["locator"]>) => locator.click({ timeout: 1500 });
    await pairedLocator(before, after, step.click, action, index, report);
  } else if ("input" in step) {
    const action = (locator: ReturnType<Page["locator"]>) => locator.fill(step.input.value, { timeout: 1500 });
    await pairedLocator(before, after, step.input.id, action, index, report);
  } else if ("check" in step) {
    const action = (locator: ReturnType<Page["locator"]>) => step.check.checked ? locator.check({ timeout: 1500 }) : locator.uncheck({ timeout: 1500 });
    await pairedLocator(before, after, step.check.id, action, index, report);
  }
}

async function pairedLocator(before: Page, after: Page, id: string, action: (locator: ReturnType<Page["locator"]>) => Promise<unknown>, step: number, report: Report): Promise<void> {
  await Promise.all([runLocator(before, "before", id, action, step, report), runLocator(after, "after", id, action, step, report)]);
}

async function runLocator(page: Page, pane: "before" | "after", id: string, action: (locator: ReturnType<Page["locator"]>) => Promise<unknown>, step: number, report: Report): Promise<void> {
  const locator = page.locator(`[data-uai-id=${JSON.stringify(id)}]`).first();
  if (await locator.count().catch(() => 0) === 0) { report.missing.push({ step, pane, id }); return; }
  await action(locator).catch(() => undefined);
}

async function scrollPage(page: Page, id: string | undefined, top: number, pane: "before" | "after", step: number, report: Report): Promise<void> {
  if (!id) { await page.evaluate((ratio) => window.scrollTo(0, document.documentElement.scrollHeight * ratio), top); return; }
  const locator = page.locator(`[data-uai-id=${JSON.stringify(id)}]`).first();
  if (!await locator.count().catch(() => 0)) { report.missing.push({ step, pane, id }); return; }
  await locator.evaluate((element, ratio) => { element.scrollTop = (element.scrollHeight - element.clientHeight) * ratio; }, top).catch(() => undefined);
}

async function navigatePair(before: Page, after: Page, baseUrl: string, path: string, timeout: number): Promise<void> {
  const origin = new URL(baseUrl).origin;
  const safe = path.replace(/^[/\\]+/, "");
  await Promise.all([
    before.goto(`${origin}/pane/before/${safe}`, { waitUntil: "domcontentloaded", timeout: Math.max(1, Math.min(timeout, 8000)) }),
    after.goto(`${origin}/pane/after/${safe}`, { waitUntil: "domcontentloaded", timeout: Math.max(1, Math.min(timeout, 8000)) })
  ]);
  await Promise.all([settlePage(before), settlePage(after)]);
}

async function settlePage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
  }).catch(() => undefined);
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState === "finished" || animation.playState === "idle"), null, { timeout: 3000 }).catch(() => undefined);
}

async function capture(report: Report, name: string, before: Page, after: Page, directory: string): Promise<void> {
  await Promise.all([settlePage(before), settlePage(after)]);
  const [beforeState, afterState] = await Promise.all([collectState(before), collectState(after)]);
  const diff = diffStates(beforeState, afterState);
  const images = {
    before: await saveFullScreenshot(before, directory, `${name}-before`),
    after: await saveFullScreenshot(after, directory, `${name}-after`)
  };
  if (diff.changedRegion) {
    const [cropBefore, cropAfter] = await saveCropPair(before, after, directory, name, diff.changedRegion);
    Object.assign(images, { cropBefore, cropAfter });
  }
  report.captures.push({ name, before: beforeState, after: afterState, diff, images });
}

async function selectCrops(report: Report, before: Page, after: Page, directory: string, maximum: number, level: number): Promise<void> {
  const withCrops = report.captures.filter((capture) => capture.images.cropBefore && capture.images.cropAfter);
  const ranked = [...withCrops].sort((a, b) => changeCount(b.diff) - changeCount(a.diff)).slice(0, maximum); // 段階 0 で評価しても、あとで uai_get_report の段階 1 で画像を出せるよう切り抜きは残す
  const keep = new Set(ranked.map((capture) => capture.name));
  await Promise.all(withCrops.filter((capture) => !keep.has(capture.name)).map(async (capture) => {
    await removeCrop(directory, capture.name);
    const { cropBefore: _before, cropAfter: _after, ...images } = capture.images;
    capture.images = images;
  }));
  void before; void after;
}

function changeCount(diff: CaptureReport["diff"]): number {
  return diff.added.length + diff.removed.length + diff.styleChanges.length + diff.boxChanges.length + diff.textChanges.length + diff.newIssues.length + diff.resolvedIssues.length + diff.animationChanges.length;
}

async function saveReport(root: string, report: Report): Promise<void> {
  const paths = getPaths(root);
  const reports = join(paths.uai, "reports");
  await mkdir(reports, { recursive: true });
  await writeFile(join(reports, report.id, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await ensureReportIgnore(paths.gitignore);
  await pruneReports(reports, 20);
}

async function ensureReportIgnore(path: string): Promise<void> {
  let text = "";
  try { text = await readFile(path, "utf8"); }
  catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause; }
  if (!text.split(/\r?\n/).some((line) => line.trim() === "reports/")) await appendFile(path, `${text && !text.endsWith("\n") ? "\n" : ""}reports/\n`, "utf8");
}

async function pruneReports(directory: string, maximum: number): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const reports = await Promise.all(entries.filter((entry) => entry.isDirectory()).map(async (entry) => ({ name: entry.name, time: (await stat(join(directory, entry.name))).mtimeMs })));
  reports.sort((a, b) => a.time - b.time);
  await Promise.all(reports.slice(0, Math.max(0, reports.length - maximum)).map((item) => rm(join(directory, item.name), { recursive: true, force: true })));
}

function reportId(scenario: string, date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${scenario}`;
}

function remaining(started: number): number { return MAX_DURATION_MS - (Date.now() - started); }
