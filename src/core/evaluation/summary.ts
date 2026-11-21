import type { CaptureDiff } from "../../shared/eval-diff.js";
import type { Report } from "./types.js";

export function summarize(report: Report, budgetTokens: number): string {
  const sections = buildSections(report);
  const output = [sections.shift()?.title || ""];
  const note = report.level >= 1 ? "段階 1 の変更箇所画像を利用できます。" : "段階 1 では変更箇所の画像を利用できます。";
  const budget = Math.max(1, budgetTokens - tokenEstimate(`\n${note}`));
  let used = tokenEstimate(output.join("\n"));
  for (const section of sections) {
    if (!section.items.length) continue;
    const header = `${section.title}:`;
    const headerCost = tokenEstimate(`${header}\n`);
    if (used + headerCost > budget) break;
    const sectionStart = output.length;
    output.push(header);
    used += headerCost;
    let index = 0;
    while (index < section.items.length) {
      const line = `  - ${section.items[index]}`;
      const cost = tokenEstimate(`${line}\n`);
      const remaining = section.items.length - index - 1;
      const markerCost = remaining ? tokenEstimate(`  - …ほか ${remaining} 件(uai_get_report の detail で取得)\n`) : 0;
      if (used + cost + markerCost > budget) break;
      output.push(line);
      used += cost;
      index += 1;
    }
    if (index < section.items.length) {
      let rest = section.items.length - index;
      const line = `  - …ほか ${rest} 件(uai_get_report の detail で取得)`;
      let lineCost = tokenEstimate(`${line}\n`);
      while (used + lineCost > budget && output.length > sectionStart + 1) {
        const removed = output.pop() || "";
        used -= tokenEstimate(`${removed}\n`);
        rest += 1;
        lineCost = tokenEstimate(`  - …ほか ${rest} 件(uai_get_report の detail で取得)\n`);
      }
      if (used + lineCost <= budget) output.push(`  - …ほか ${rest} 件(uai_get_report の detail で取得)`);
      break;
    }
  }
  output.push(note);
  return output.join("\n");
}

export function tokenEstimate(text: string): number { return Math.ceil(text.length / 2); }

function buildSections(report: Report): Array<{ title: string; items: string[] }> {
  const captures = report.captures.map((capture) => `${capture.name}: 変化 ${countChanges(capture.diff)} 件、問題 +${capture.diff.newIssues.length}/-${capture.diff.resolvedIssues.length} 件`);
  const base = [`scenario: ${report.scenario}`, `captures:`, ...(captures.length ? captures.map((line) => `  - ${line}`) : ["  - なし"]), `missing: ${report.missing.length}`, `timedOut: ${report.timedOut}`].join("\n");
  return [
    { title: base, items: [] },
    { title: "missing", items: report.missing.map((item) => `step ${item.step} ${item.pane} ${item.id} がありません`) },
    { title: "newIssues", items: flatten(report, (diff) => diff.newIssues.map((item) => `${item.kind} ${item.id}: ${item.detail}`)) },
    { title: "resolvedIssues", items: flatten(report, (diff) => diff.resolvedIssues.map((item) => `${item.kind} ${item.id}: ${item.detail}`)) },
    { title: "changes", items: flatten(report, changesFor) },
    { title: "animationChanges", items: flatten(report, (diff) => diff.animationChanges.map((item) => `${item.id || "(不明)"} ${item.property}: ${item.from?.duration ?? "なし"} → ${item.to?.duration ?? "なし"}ms`)) },
    { title: "added / removed", items: flatten(report, (diff) => [...diff.added.map((item) => `追加 ${item.id}`), ...diff.removed.map((item) => `削除 ${item.id}`)]) }
  ];
}

function flatten(report: Report, map: (diff: CaptureDiff) => string[]): string[] {
  return report.captures.flatMap((capture) => map(capture.diff).map((line) => `${capture.name} ${line}`));
}

function changesFor(diff: CaptureDiff): string[] {
  const grouped = new Map<string, string[]>();
  const add = (id: string, label: string) => grouped.set(id, [...(grouped.get(id) || []), label]);
  for (const item of diff.styleChanges) add(item.id, `${item.property}: ${item.from ?? "なし"} → ${item.to ?? "なし"}`);
  for (const item of diff.boxChanges) add(item.id, `box ${item.from.join(",")} → ${item.to.join(",")}`);
  for (const item of diff.textChanges) add(item.id, `text ${item.from ?? "なし"} → ${item.to ?? "なし"}`);
  return [...grouped].map(([id, labels]) => `${id}: ${labels.join("; ")}`);
}

function countChanges(diff: CaptureDiff): number {
  return diff.added.length + diff.removed.length + diff.styleChanges.length + diff.boxChanges.length + diff.textChanges.length + diff.animationChanges.length;
}
