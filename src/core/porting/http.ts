import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { verifyMapping } from "./verify-map.js";
import { compareReal } from "./real-compare.js";
import { markPorted, readPortQueue } from "./queue.js";
import type { RealCompareInput } from "./types.js";

const RealInputSchema = z.object({
  screen: z.string().min(1), source: z.enum(["android", "image", "url"]), imagePath: z.string().optional(), url: z.string().optional(),
  device: z.string().optional(), crop: z.object({ top: z.number().nonnegative().optional(), bottom: z.number().nonnegative().optional() }).optional()
});

export async function handlePortingApi(request: IncomingMessage, response: ServerResponse, root: string, url: URL, broadcast: (message: object) => void): Promise<boolean> {
  if (url.pathname === "/api/mapping" && request.method === "GET") return sendResult(response, () => verifyMapping(root));
  if (url.pathname === "/api/compare-real" && request.method === "POST") return compareRoute(request, response, root);
  if (url.pathname === "/api/port-queue" && request.method === "GET") {
    return sendResult(response, async () => (await readPortQueue(root)).filter((item) => url.searchParams.get("all") === "true" || !item.ported));
  }
  const match = url.pathname.match(/^\/api\/port-queue\/([^/]+)\/ported$/);
  if (match && request.method === "POST") return markRoute(request, response, root, decodeURIComponent(match[1]), broadcast);
  return false;
}

async function compareRoute(request: IncomingMessage, response: ServerResponse, root: string): Promise<boolean> {
  try {
    const parsed = RealInputSchema.safeParse(await readBody(request));
    if (!parsed.success) return send(response, 400, { ok: false, error: "実機比較の入力内容が正しくありません" });
    return send(response, 200, await compareReal(root, parsed.data as RealCompareInput));
  } catch (cause) { return sendError(response, cause); }
}

async function markRoute(request: IncomingMessage, response: ServerResponse, root: string, id: string, broadcast: (message: object) => void): Promise<boolean> {
  try {
    const body = await readBody(request);
    if (body.note !== undefined && typeof body.note !== "string") return send(response, 400, { ok: false, error: "note は文字列で指定してください" });
    const item = await markPorted(root, id, body.note as string | undefined);
    broadcast({ type: "portQueue" });
    return send(response, 200, item);
  } catch (cause) { return sendError(response, cause); }
}

async function sendResult(response: ServerResponse, task: () => Promise<unknown>): Promise<boolean> {
  try { return send(response, 200, await task()); }
  catch (cause) { return sendError(response, cause); }
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch { throw new Error("リクエストの JSON が正しくありません"); }
}

function sendError(response: ServerResponse, cause: unknown): boolean {
  return send(response, 500, { ok: false, error: cause instanceof Error ? cause.message : "処理中にエラーが発生しました" });
}

function send(response: ServerResponse, status: number, value: unknown): boolean {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
  return true;
}
