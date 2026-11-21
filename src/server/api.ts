import type { IncomingMessage, ServerResponse } from "node:http";
import { loadConfig } from "../core/config.js";
import { readState } from "../core/state.js";
import { listSnapshots } from "../core/snapshots.js";
import { DEVICES } from "../core/devices.js";
import { isGitRepo } from "../core/git.js";
import { createSnapshot } from "../core/snapshots.js";
import { adopt, reject } from "../core/adopt.js";
import { readInstructions, createInstruction, updateInstruction, deleteInstruction, sendDrafts, InstructionStatus } from "../core/instructions.js";
import { z } from "zod";
import { EditSchema } from "../core/instructions.js";
import { handleEvaluationApi } from "./api-eval.js";
import { handlePortingApi } from "../core/porting/http.js";

export async function handleApi(request: IncomingMessage, response: ServerResponse, root: string, url: URL, broadcast: (message: object) => void): Promise<boolean> {
  if (await handlePortingApi(request, response, root, url, broadcast)) return true;
  if (await handleEvaluationApi(request, response, root, url, broadcast)) return true;
  if (url.pathname === "/api/health" && request.method === "GET") return json(response, 200, { ok: true });
  if (url.pathname === "/api/state" && request.method === "GET") {
    try {
      const [config, state, snapshots, hasGit] = await Promise.all([loadConfig(root), readState(root), listSnapshots(root), isGitRepo(root)]);
      return json(response, 200, {
        target: config.target,
        devices: DEVICES,
        defaultDevice: config.defaultDevice,
        activeSnapshot: state.activeSnapshot,
        snapshots,
        hasGit
      });
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/snapshot" && request.method === "POST") {
    try {
      const snapshot = await createSnapshot(root);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "state" });
      return json(response, 200, snapshot);
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/adopt" && request.method === "POST") {
    try {
      const body = await readJson(request);
      const result = await adopt(root, typeof body.summary === "string" ? body.summary : undefined);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "reload", pane: "after" });
      broadcast({ type: "state" });
      broadcast({ type: "portQueue" });
      broadcast({ type: "instructions" });
      return json(response, 200, result);
    } catch (cause) { return jsonError(response, cause); }
  }
  if (url.pathname === "/api/reject" && request.method === "POST") {
    try {
      await reject(root);
      broadcast({ type: "reload", pane: "before" });
      broadcast({ type: "reload", pane: "after" });
      broadcast({ type: "state" });
      broadcast({ type: "instructions" });
      return json(response, 200, { ok: true });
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
      const state = await readState(root);
      const created = await createInstruction(root, { ...parsed.data, snapshot: state.activeSnapshot });
      broadcast({ type: "instructions" });
      return json(response, 201, created);
    } catch (cause) {
      if (cause instanceof Error && cause.message.includes("リクエストの JSON")) return json(response, 400, { ok: false, error: cause.message });
      return jsonError(response, cause);
    }
  }
  if (url.pathname === "/api/instructions/send" && request.method === "POST") {
    try {
      const sent = await sendDrafts(root);
      broadcast({ type: "instructions" });
      return json(response, 200, { sent });
    } catch (cause) { return jsonError(response, cause); }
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
        if (cause instanceof Error && cause.message === "送信済みの指示は削除できません") return json(response, 400, { ok: false, error: cause.message });
        return jsonError(response, cause);
      }
    }
  }
  return false;
}

async function readJson(request: IncomingMessage): Promise<{ summary?: string }> {
  let text = "";
  for await (const chunk of request) text += String(chunk);
  if (!text) return {};
  try { return JSON.parse(text) as { summary?: string }; } catch { throw new Error("リクエストの JSON が正しくありません"); }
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
