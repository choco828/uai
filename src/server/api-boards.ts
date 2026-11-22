import type { IncomingMessage, ServerResponse } from "node:http";
import {
  addVariant, createBoard, deleteBoard, deleteVariant, listBoards, readBoard, readPart, updateVariant
} from "../core/boards/store.js";
import { applyVariant } from "../core/boards/apply.js";

export async function handleBoardsApi(request: IncomingMessage, response: ServerResponse, root: string, url: URL, broadcast: (message: object) => void): Promise<boolean> {
  if (url.pathname === "/api/boards" && request.method === "GET") {
    try { return json(response, 200, await listBoards(root)); } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/boards" && request.method === "POST") {
    try {
      const body = await readJson(request);
      if (typeof body.name !== "string" || typeof body.target !== "string" || typeof body.screen !== "string" ||
          typeof body.width !== "number" || !Number.isFinite(body.width) || typeof body.height !== "number" || !Number.isFinite(body.height)) {
        return json(response, 400, { ok: false, error: "お題の入力内容が正しくありません" });
      }
      const board = await createBoard(root, { name: body.name, target: body.target, screen: body.screen, width: body.width, height: body.height });
      broadcast({ type: "boards" });
      return json(response, 200, board);
    } catch (cause) { return json(response, 400, { ok: false, error: cause instanceof Error ? cause.message : "お題を作成できませんでした" }); }
  }
  const boardMatch = url.pathname.match(/^\/api\/boards\/([a-z0-9][a-z0-9-]{0,39})$/);
  if (boardMatch) {
    const name = boardMatch[1];
    if (request.method === "DELETE") {
      try { await deleteBoard(root, name); broadcast({ type: "boards" }); return json(response, 200, { ok: true }); }
      catch (cause) { return jsonError(response, cause); }
    }
  }
  const partMatch = url.pathname.match(/^\/api\/boards\/([a-z0-9][a-z0-9-]{0,39})\/parts\/([A-Z]+|original)$/);
  if (partMatch && request.method === "GET") {
    try { return json(response, 200, await readPart(root, partMatch[1], partMatch[2])); }
    catch (cause) { return json(response, 404, { ok: false, error: cause instanceof Error ? cause.message : "パーツが見つかりません" }); }
  }
  const variantMatch = url.pathname.match(/^\/api\/boards\/([a-z0-9][a-z0-9-]{0,39})\/variants\/([A-Z]+)$/);
  if (variantMatch) {
    const [, name, letter] = variantMatch;
    if (request.method === "PATCH") {
      try {
        const body = await readJson(request);
        if (body.model !== undefined && (typeof body.model !== "string" || !body.model.trim() || body.model.trim().length > 60)) {
          return json(response, 400, { ok: false, error: "model は前後の空白を除いて 1〜60 文字にしてください" });
        }
        if (body.effort !== undefined && (typeof body.effort !== "string" || !body.effort.trim() || body.effort.trim().length > 60)) {
          return json(response, 400, { ok: false, error: "effort は前後の空白を除いて 1〜60 文字にしてください" });
        }
        if (body.adopted !== undefined && typeof body.adopted !== "boolean") return json(response, 400, { ok: false, error: "adopted は true または false にしてください" });
        await updateVariant(root, name, letter, null, body);
        broadcast({ type: "boards" });
        return json(response, 200, { ok: true });
      } catch (cause) { return json(response, 400, { ok: false, error: cause instanceof Error ? cause.message : "案を更新できませんでした" }); }
    }
    if (request.method === "DELETE") {
      try { await deleteVariant(root, name, letter); broadcast({ type: "boards" }); return json(response, 200, { ok: true }); }
      catch (cause) { return json(response, 404, { ok: false, error: cause instanceof Error ? cause.message : "案を削除できませんでした" }); }
    }
  }
  const applyMatch = url.pathname.match(/^\/api\/boards\/([a-z0-9][a-z0-9-]{0,39})\/apply$/);
  if (applyMatch && request.method === "POST") {
    try {
      const body = await readJson(request);
      if (typeof body.letter !== "string" || !/^([A-Z]+|original)$/.test(body.letter)) return json(response, 400, { ok: false, error: "letter が正しくありません" });
      await applyVariant(root, applyMatch[1], body.letter);
      broadcast({ type: "reload", pane: "after" });
      broadcast({ type: "boards" });
      return json(response, 200, { ok: true });
    } catch (cause) { return json(response, 400, { ok: false, error: cause instanceof Error ? cause.message : "案を書き込めませんでした" }); }
  }
  return false;
}

async function readJson(request: IncomingMessage): Promise<Record<string, any>> {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
    if (Buffer.byteLength(text, "utf8") > 256 * 1024) throw new Error("リクエストの JSON が大きすぎます");
  }
  if (!text) return {};
  try { return JSON.parse(text) as Record<string, any>; } catch { throw new Error("リクエストの JSON が正しくありません"); }
}

function json(response: ServerResponse, status: number, value: unknown): boolean {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
  return true;
}

function jsonError(response: ServerResponse, cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : "処理中にエラーが発生しました";
  return json(response, 500, { ok: false, error: message });
}
