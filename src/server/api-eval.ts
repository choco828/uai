import type { IncomingMessage, ServerResponse } from "node:http";
import { findProjectRoot } from "../core/paths.js";
import { parseScenario } from "../shared/scenario.js";
import { runEvaluation } from "../core/evaluation/runner.js";
import { listReports, listScenarios, readReport, saveScenario } from "../core/evaluation/storage.js";

let evaluatingRoot: string | null = null;

export async function handleEvaluationApi(request: IncomingMessage, response: ServerResponse, root: string, url: URL, broadcast: (message: object) => void): Promise<boolean> {
  if (url.pathname === "/api/scenarios" && request.method === "GET") return send(response, 200, await listScenarios(root));
  if (url.pathname === "/api/scenarios" && request.method === "POST") return saveScenarioRequest(request, response, root);
  if (url.pathname === "/api/evaluate" && request.method === "POST") return evaluateRequest(request, response, root, broadcast);
  if (url.pathname === "/api/reports" && request.method === "GET") return send(response, 200, await listReports(root));
  const match = /^\/api\/reports\/([^/]+)$/.exec(url.pathname);
  if (match && request.method === "GET") {
    try { return send(response, 200, await readReport(root, decodeURIComponent(match[1]))); }
    catch (cause) { return send(response, 404, { ok: false, error: cause instanceof Error ? cause.message : "レポートを取得できません" }); }
  }
  return false;
}

async function saveScenarioRequest(request: IncomingMessage, response: ServerResponse, root: string): Promise<boolean> {
  try {
    const body = await readBody(request);
    if (typeof body.name !== "string" || typeof body.yaml !== "string") return send(response, 400, { ok: false, error: "name と yaml を指定してください" });
    const scenario = parseScenario(body.yaml);
    if (scenario.name !== body.name) return send(response, 400, { ok: false, error: "シナリオ名と YAML の name が一致しません" });
    await saveScenario(root, body.name, body.yaml);
    return send(response, 200, { ok: true, name: scenario.name });
  } catch (cause) { return send(response, 400, { ok: false, error: cause instanceof Error ? cause.message : "シナリオを保存できません" }); }
}

async function evaluateRequest(request: IncomingMessage, response: ServerResponse, root: string, broadcast: (message: object) => void): Promise<boolean> {
  if (evaluatingRoot) return send(response, 409, { ok: false, error: "評価を実行中です" });
  evaluatingRoot = root;
  try {
    const body = await readBody(request);
    if (typeof body.scenario !== "string" || (body.level !== undefined && ![0, 1, 2].includes(body.level as number))) return send(response, 400, { ok: false, error: "評価の入力内容が正しくありません" });
    const report = await runEvaluation(root, body.scenario, { level: (body.level as 0 | 1 | 2 | undefined) ?? 0 });
    broadcast({ type: "report", id: report.id });
    return send(response, 200, report);
  } catch (cause) { return send(response, 500, { ok: false, error: cause instanceof Error ? cause.message : "評価に失敗しました" }); }
  finally { evaluatingRoot = null; }
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { throw new Error("リクエストの JSON が正しくありません"); }
}

function send(response: ServerResponse, status: number, value: unknown): boolean {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
  return true;
}
