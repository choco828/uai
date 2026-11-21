import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getPaths } from "../paths.js";
import { parseScenario, stringifyScenario } from "../../shared/scenario.js";
import type { Report } from "./types.js";

export async function saveScenario(root: string, name: string, yaml: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(name)) throw new Error("シナリオ名は小文字英数字とハイフンで指定してください");
  const scenario = parseScenario(yaml);
  if (scenario.name !== name) throw new Error("シナリオ名と YAML の name が一致しません");
  const directory = join(getPaths(root).uai, "scenarios");
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${name}.yaml`), stringifyScenario(scenario), "utf8");
  return scenario;
}

export async function listScenarios(root: string): Promise<Array<{ name: string; steps: number; captures: number }>> {
  const directory = join(getPaths(root).uai, "scenarios");
  const files = await readdir(directory).catch(() => []);
  const scenarios = [];
  for (const file of files.filter((item) => /^[a-z0-9][a-z0-9-]{0,63}\.yaml$/.test(item))) {
    try {
      const scenario = parseScenario(await readFile(join(directory, file), "utf8"));
      scenarios.push({ name: scenario.name, steps: scenario.steps.length, captures: scenario.steps.filter((step) => "capture" in step).length });
    } catch { /* 壊れたシナリオは一覧から除外します */ }
  }
  return scenarios.sort((a, b) => a.name.localeCompare(b.name));
}

export async function readReport(root: string, id: string): Promise<Report> {
  if (!/^[0-9]{8}-[0-9]{6}-[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error("レポート ID が正しくありません");
  try { return JSON.parse(await readFile(join(getPaths(root).uai, "reports", id, "report.json"), "utf8")) as Report; }
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`レポートが見つかりません: ${id}`);
    throw cause;
  }
}

export async function listReports(root: string): Promise<Array<{ id: string; scenario: string; createdAt: string; issueCount: number; changeCount: number }>> {
  const directory = join(getPaths(root).uai, "reports");
  const files = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const result = [];
  for (const item of files.filter((entry) => entry.isDirectory())) {
    try {
      const report = await readReport(root, item.name);
      const issueCount = report.captures.reduce((sum, capture) => sum + capture.diff.newIssues.length, 0);
      const changeCount = report.captures.reduce((sum, capture) => sum + diffCount(capture.diff), 0);
      result.push({ id: report.id, scenario: report.scenario, createdAt: report.createdAt, issueCount, changeCount });
    } catch { /* 不完全なレポートは一覧から除外します */ }
  }
  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function diffCount(diff: Report["captures"][number]["diff"]): number {
  return diff.added.length + diff.removed.length + diff.styleChanges.length + diff.boxChanges.length + diff.textChanges.length + diff.newIssues.length + diff.resolvedIssues.length + diff.animationChanges.length;
}
