import { findProjectRoot } from "../paths.js";
import { verifyMapping, summarizeMapping } from "./verify-map.js";

export async function verifyCommand(cwd: string, print: (summary: string) => void): Promise<number> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const report = await verifyMapping(root);
  print(summarizeMapping(report));
  return report.mappings.some((item) => item.status === "missing") || report.duplicateIds.length > 0 ? 1 : 0;
}
