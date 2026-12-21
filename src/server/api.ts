import type { IncomingMessage, ServerResponse } from "node:http";
import { loadConfig } from "../core/config.js";
import { ensureBefore, copyAfterToBefore } from "../core/sides.js";
import { createCheckpoint, deleteCheckpoint, ensureInitialCheckpoint, selectBeforeCheckpoint } from "../core/checkpoints.js";
import { DEVICES } from "../core/devices.js";
import { isGitRepo } from "../core/git.js";
import { adopt, reject } from "../core/adopt.js";
import { readInstructions, createInstruction, updateInstruction, deleteInstruction, InstructionStatus } from "../core/instructions.js";
import { z } from "zod";
import { EditSchema } from "../core/instructions.js";
import { handleEvaluationApi } from "./api-eval.js";
import { handlePortingApi } from "../core/porting/http.js";
import { readDebugValues, writeDebugValues } from "../core/debug-values.js";
import type { DebugValues } from "../shared/debug.js";
import { readCanvas, writeCanvas } from "../core/canvas-store.js";
import { handleBoardsApi } from "./api-boards.js";
import { MAX_CANVAS_ASSET_BYTES, isCanvasAssetName, saveCanvasAsset } from "../core/canvas-assets.js";
import { getPaths } from "../core/paths.js";
import { isSafePath, serveStaticFile } from "./static.js";

export async function handleApi(request: IncomingMessage, response: ServerResponse, root: string, url: URL, broadcast: (message: object) => void): Promise<boolean> {
  if (await handleBoardsApi(request, response, root, url, broadcast)) return true;
  if (await handlePortingApi(request, response, root, url, broadcast)) return true;
  if (await handleEvaluationApi(request, response, root, url, broadcast)) return true;
  if (url.pathname === "/api/debug-values" && request.method === "GET") {
    try { return json(response, 200, await readDebugValues(root)); }
    catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/debug-values" && request.method === "PUT") {
    try {
      const body = await readUnknownJson(request);
      await writeDebugValues(root, body as DebugValues);
      return json(response, 200, { ok: true });
    } catch (cause) {
      if (cause instanceof Error && (cause.message.includes("JSON") || cause.message.includes("デバッグ値"))) {
        return json(response, 400, { ok: false, error: cause.message });
      }
      return jsonError(response, cause);
    }
  }
  if (url.pathname === "/api/health" && request.method === "GET") return json(response, 200, { ok: true });
  if (url.pathname === "/api/canvas-assets" && request.method === "POST") {
    try {
      const bytes = await readBinary(request, MAX_CANVAS_ASSET_BYTES);
      const asset = await saveCanvasAsset(root, bytes, request.headers["content-type"]);
      return json(response, 200, { url: asset.url });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "画像を保存できませんでした";
      if (message.includes("画像")) return json(response, 400, { ok: false, error: message });
      return jsonError(response, cause);
    }
  }
  if (url.pathname.startsWith("/canvas-assets/") && request.method === "GET") {
    const name = url.pathname.slice("/canvas-assets/".length);
    const directory = getPaths(root).canvasAssets;
    if (!isCanvasAssetName(name) || !isSafePath(directory, name)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("ファイルが見つかりません");
      return true;
    }
    const served = await serveStaticFile(response, directory, name);
    if (!served) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("ファイルが見つかりません");
    }
    return true;
  }
  if (url.pathname === "/api/canvas" && request.method === "GET") {
    try { return json(response, 200, { canvas: await readCanvas(root) }); }
    catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/canvas" && request.method === "PUT") {
    let body: unknown;
    try { body = await readUnknownJson(request, 4 * 1024 * 1024); }
    catch (cause) { return json(response, 400, { ok: false, error: cause instanceof Error ? cause.message : "JSON を読めませんでした" }); }
    try {
      const canvas = await writeCanvas(root, body);
      return json(response, 200, { ok: true, canvas });
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("キャンバス")) return json(response, 400, { ok: false, error: cause.message });
      return jsonError(response, cause);
    }
  }
  if (url.pathname === "/api/state" && request.method === "GET") {
    try {
      await ensureBefore(root);
      const [config, hasGit] = await Promise.all([loadConfig(root), isGitRepo(root)]);
      return json(response, 200, {
        target: config.target,
        devices: DEVICES,
        defaultDevice: config.defaultDevice,
        beforeDir: ".uai/before",
        afterDir: ".uai/prototype",
        hasGit
      });
    } catch (cause) { return jsonError(response, cause); }
  }
  if ((url.pathname === "/api/copy-to-before" || url.pathname === "/api/snapshot") && request.method === "POST") {
    try {
      const result = await copyAfterToBefore(root);
      await selectBeforeCheckpoint(root, null);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "state" });
      broadcast({ type: "checkpoints" });
      return json(response, 200, { ok: true, backup: result.backup });
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/checkpoints" && request.method === "GET") {
    try { return json(response, 200, await ensureInitialCheckpoint(root)); }
    catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/checkpoints" && request.method === "POST") {
    try {
      const body = await readUnknownJson(request);
      const parsed = z.object({ name: z.string().optional(), from: z.enum(["before", "after"]).optional() }).safeParse(body);
      if (!parsed.success) return json(response, 400, { ok: false, error: "チェックポイントの入力内容が正しくありません" });
      const created = await createCheckpoint(root, { name: parsed.data.name, from: parsed.data.from ?? "after", source: "manual" });
      broadcast({ type: "checkpoints" });
      return json(response, 201, created);
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("JSON")) return json(response, 400, { ok: false, error: cause.message });
      return jsonError(response, cause);
    }
  }
  if (url.pathname === "/api/checkpoints/active" && request.method === "PUT") {
    try {
      const body = await readUnknownJson(request);
      const parsed = z.object({ id: z.string().nullable() }).safeParse(body);
      if (!parsed.success) return json(response, 400, { ok: false, error: "チェックポイント ID を指定してください" });
      const state = await selectBeforeCheckpoint(root, parsed.data.id);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "checkpoints" });
      return json(response, 200, state);
    } catch (cause) {
      if (cause instanceof Error && (cause.message.includes("見つかりません") || cause.message.includes("JSON"))) {
        return json(response, 400, { ok: false, error: cause.message });
      }
      return jsonError(response, cause);
    }
  }
  const checkpointMatch = url.pathname.match(/^\/api\/checkpoints\/([^/]+)$/);
  if (checkpointMatch && request.method === "DELETE") {
    try {
      const id = decodeURIComponent(checkpointMatch[1]);
      const result = await deleteCheckpoint(root, id);
      if (result.activeChanged) broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "checkpoints" });
      return json(response, 200, { ok: true, ...result.state });
    } catch (cause) {
      if (cause instanceof Error && (cause.message.includes("見つかりません") || cause.message.includes("正しくありません"))) {
        return json(response, 404, { ok: false, error: cause.message });
      }
      return jsonError(response, cause);
    }
  }
  if (url.pathname === "/api/adopt" && request.method === "POST") {
    try {
      const body = await readUnknownJson(request);
      const parsed = z.object({ side: z.enum(["before", "after"]), summary: z.string().optional() }).safeParse(body);
      if (!parsed.success) return json(response, 400, { ok: false, error: "採用側を before または after で指定してください" });
      const result = await adopt(root, parsed.data);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "reload", pane: "after" });
      broadcast({ type: "state" });
      broadcast({ type: "checkpoints" });
      broadcast({ type: "portQueue" });
      broadcast({ type: "instructions" });
      return json(response, 200, result);
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/reject" && request.method === "POST") {
    try {
      const result = await reject(root);
      broadcast({ type: "reload", pane: "after" });
      broadcast({ type: "state" });
      broadcast({ type: "instructions" });
      return json(response, 200, result);
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/instructions" && request.method === "GET") {
    try {
      const status = url.searchParams.get("status");
      const items = await readInstructions(root);
      return json(response, 200, status ? items.filter((item) => item.status === status) : items);
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/instructions" && request.method === "POST") {
    try {
      const body = await readJson(request);
      const schema = z.object({
        comment: z.string(),
        pane: z.enum(["before", "after"]),
        screen: z.string(),
        device: z.string(),
        rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        elements: z.array(z.object({
          id: z.string().optional(), target: z.string().optional(), tag: z.string(),
          text: z.string().optional(), box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
          style: z.record(z.string(), z.string())
        })),
        edit: EditSchema.optional()
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return json(response, 400, { ok: false, error: "指示の入力内容が正しくありません" });
      if (!parsed.data.comment.trim() && !parsed.data.edit) return json(response, 400, { ok: false, error: "コメントを入力してください" });
      const created = await createInstruction(root, { ...parsed.data, snapshot: null });
      broadcast({ type: "instructions" });
      return json(response, 201, created);
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("リクエストの JSON")) return json(response, 400, { ok: false, error: cause.message });
      return jsonError(response, cause);
    }
  }
  const instructionMatch = url.pathname.match(/^\/api\/instructions\/([^/]+)$/);
  if (instructionMatch) {
    const id = decodeURIComponent(instructionMatch[1]);
    if (request.method === "PATCH") {
      try {
        const body = await readJson(request);
        const schema = z.object({ status: InstructionStatus.optional(), comment: z.string().optional() });
        const parsed = schema.safeParse(body);
        if (!parsed.success) return json(response, 400, { ok: false, error: "指示の更新内容が正しくありません" });
        const updated = await updateInstruction(root, id, parsed.data);
        broadcast({ type: "instructions" });
        return json(response, 200, updated);
      } catch (cause) {
        if (cause instanceof Error && cause.message.includes("リクエストの JSON")) return json(response, 400, { ok: false, error: cause.message });
        return jsonError(response, cause);
      }
    }
    if (request.method === "DELETE") {
      try {
        await deleteInstruction(root, id);
        broadcast({ type: "instructions" });
        return json(response, 200, { ok: true });
      } catch (cause) {
        if (cause instanceof Error && cause.message === "AI が対応中のため削除できません") return json(response, 409, { ok: false, error: cause.message });
        if (cause instanceof Error && cause.message.startsWith("指示が見つかりません:")) return json(response, 404, { ok: false, error: cause.message });
        return jsonError(response, cause);
      }
    }
  }
  return false;
}

async function readJson(request: IncomingMessage): Promise<{ summary?: string }> {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
    if (Buffer.byteLength(text, "utf8") > 256 * 1024) throw new Error("リクエストの JSON が大きすぎます");
  }
  if (!text) return {};
  try { return JSON.parse(text) as { summary?: string }; } catch { throw new Error("リクエストの JSON が正しくありません"); }
}

async function readUnknownJson(request: IncomingMessage, limit = 256 * 1024): Promise<unknown> {
  let text = "";
  for await (const chunk of request) {
    text += String(chunk);
    if (Buffer.byteLength(text, "utf8") > limit) throw new Error("リクエストの JSON が大きすぎます");
  }
  if (!text) return {};
  try { return JSON.parse(text) as unknown; } catch { throw new Error("リクエストの JSON が正しくありません"); }
}

async function readBinary(request: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > limit) throw new Error("画像が大きすぎます(10MB まで)");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

export function json(response: ServerResponse, status: number, value: unknown): boolean {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
  return true;
}

export function jsonError(response: ServerResponse, cause: unknown): boolean {
  const message = cause instanceof Error ? cause.message : "処理中にエラーが発生しました";
  return json(response, 500, { ok: false, error: message });
}
