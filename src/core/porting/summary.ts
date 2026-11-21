import type { RealReport } from "./types.js";

export function summarizeReal(report: RealReport, budget: number): string {
  const lines = [`全体の差分率: ${(report.differenceRate * 100).toFixed(2)}%${report.differenceRate < 0.02 ? "（ほぼ一致）" : ""}`];
  if (report.aspectWarning) lines.push("縦横比が 3% を超えて異なります");
  for (const [index, region] of report.regions.entries()) {
    const [x, y, width, height] = region.box;
    const elements = region.elements.map((item) => `${item.id}${item.target ? ` (${item.target})` : ""}`).join("、") || "近い要素なし";
    lines.push(`領域 ${index + 1}: x=${x}, y=${y}, ${width}×${height}、差分率 ${(region.differenceRate * 100).toFixed(1)}%、${elements}`);
  }
  return limitText(lines.join("\n"), budget);
}

function limitText(text: string, budget: number): string {
  const maxChars = Math.max(32, Math.floor(budget * 3.5));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 20)}\n…トークン予算で省略`;
}
