import { appendFile, cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { loadConfig } from "./config.js";
import { getPaths } from "./paths.js";
import { backupName, ensureBefore } from "./sides.js";

export type CheckpointSource = "initial" | "adopt" | "manual";

export interface CheckpointMeta {
  id: string;
  name: string;
  createdAt: string;
  source: CheckpointSource;
}

export interface CheckpointsState {
  /** null のときは既定の .uai/before を表示する */
  activeBeforeId: string | null;
  items: CheckpointMeta[];
}

const CHECKPOINT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function isCheckpointId(id: string): boolean {
  return CHECKPOINT_ID.test(id);
}

export async function listCheckpoints(root: string): Promise<CheckpointsState> {
  const paths = getPaths(root);
  const raw = await readIndex(paths.checkpointsIndex);
  const items: CheckpointMeta[] = [];
  for (const item of raw.items) {
    if (!item || typeof item.id !== "string" || !isCheckpointId(item.id)) continue;
    if (!await isDirectory(join(paths.checkpoints, item.id))) continue;
    items.push({
      id: item.id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.id,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
      source: item.source === "initial" || item.source === "adopt" || item.source === "manual" ? item.source : "manual"
    });
  }
  const activeBeforeId = raw.activeBeforeId && items.some((item) => item.id === raw.activeBeforeId)
    ? raw.activeBeforeId
    : null;
  return { activeBeforeId, items };
}

export async function ensureInitialCheckpoint(root: string): Promise<CheckpointsState> {
  await ensureBefore(root);
  const current = await listCheckpoints(root);
  if (current.items.length > 0) return current;
  await createCheckpoint(root, { name: "初期状態", from: "before", source: "initial" });
  return listCheckpoints(root);
}

export async function createCheckpoint(
  root: string,
  options: { name?: string; from?: "before" | "after"; source?: CheckpointSource } = {}
): Promise<CheckpointMeta> {
  await ensureBefore(root);
  const paths = getPaths(root);
  const source: CheckpointSource = options.source ?? "manual";
  const from = options.from ?? "after";
  const now = new Date();
  const id = `${backupName(now)}-${randomBytes(3).toString("hex")}`;
  const fallbackName = source === "adopt" ? `デザイン確定 ${formatShortTime(now)}` : `チェックポイント ${formatShortTime(now)}`;
  const name = (options.name ?? "").trim().slice(0, 60) || fallbackName;
  const sourceDir = from === "before" ? await resolveBeforeDir(root) : paths.prototype;

  await mkdir(paths.checkpoints, { recursive: true });
  await ensureCheckpointIgnore(paths.gitignore);
  await cp(sourceDir, join(paths.checkpoints, id), { recursive: true });

  const state = await listCheckpoints(root);
  const meta: CheckpointMeta = { id, name, createdAt: now.toISOString(), source };
  const next: CheckpointsState = { activeBeforeId: state.activeBeforeId, items: [meta, ...state.items] };
  const pruned = await pruneAutoCheckpoints(root, next);
  await writeIndex(paths.checkpointsIndex, pruned);
  return meta;
}

export async function selectBeforeCheckpoint(root: string, id: string | null): Promise<CheckpointsState> {
  const paths = getPaths(root);
  const state = await listCheckpoints(root);
  if (id !== null) {
    if (!isCheckpointId(id) || !state.items.some((item) => item.id === id)) {
      throw new Error(`チェックポイントが見つかりません: ${id}`);
    }
  }
  const next: CheckpointsState = { ...state, activeBeforeId: id };
  if (next.items.length > 0 || id !== null) {
    await mkdir(paths.checkpoints, { recursive: true });
    await ensureCheckpointIgnore(paths.gitignore);
    await writeIndex(paths.checkpointsIndex, next);
  }
  return next;
}

export async function deleteCheckpoint(root: string, id: string): Promise<{ state: CheckpointsState; activeChanged: boolean }> {
  if (!isCheckpointId(id)) throw new Error(`チェックポイント ID が正しくありません: ${id}`);
  const paths = getPaths(root);
  const state = await listCheckpoints(root);
  if (!state.items.some((item) => item.id === id)) throw new Error(`チェックポイントが見つかりません: ${id}`);
  await rm(join(paths.checkpoints, id), { recursive: true, force: true });
  const activeChanged = state.activeBeforeId === id;
  const next: CheckpointsState = {
    activeBeforeId: activeChanged ? null : state.activeBeforeId,
    items: state.items.filter((item) => item.id !== id)
  };
  await mkdir(paths.checkpoints, { recursive: true });
  await writeIndex(paths.checkpointsIndex, next);
  return { state: next, activeChanged };
}

export async function resolveBeforeDir(root: string): Promise<string> {
  const paths = getPaths(root);
  const state = await listCheckpoints(root);
  if (state.activeBeforeId) {
    const dir = join(paths.checkpoints, state.activeBeforeId);
    if (await isDirectory(dir)) return dir;
  }
  return paths.before;
}

async function pruneAutoCheckpoints(root: string, state: CheckpointsState): Promise<CheckpointsState> {
  const max = await loadConfig(root).then((config) => config.snapshots.max).catch(() => 20);
  const adoptItems = state.items.filter((item) => item.source === "adopt");
  if (adoptItems.length <= max) return state;
  const removable = adoptItems.slice(max).filter((item) => item.id !== state.activeBeforeId);
  const removeIds = new Set(removable.map((item) => item.id));
  const paths = getPaths(root);
  await Promise.all(removable.map((item) => rm(join(paths.checkpoints, item.id), { recursive: true, force: true })));
  return {
    activeBeforeId: state.activeBeforeId,
    items: state.items.filter((item) => !removeIds.has(item.id))
  };
}

async function readIndex(path: string): Promise<CheckpointsState> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<CheckpointsState>;
    return {
      activeBeforeId: typeof parsed.activeBeforeId === "string" ? parsed.activeBeforeId : null,
      items: Array.isArray(parsed.items) ? parsed.items : []
    };
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return { activeBeforeId: null, items: [] };
    return { activeBeforeId: null, items: [] };
  }
}

async function writeIndex(path: string, state: CheckpointsState): Promise<void> {
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

async function ensureCheckpointIgnore(gitignorePath: string): Promise<void> {
  let text = "";
  try { text = await readFile(gitignorePath, "utf8"); }
  catch (cause) { if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause; }
  if (!text.split(/\r?\n/).some((line) => line.trim() === "checkpoints/")) {
    await appendFile(gitignorePath, `${text && !text.endsWith("\n") ? "\n" : ""}checkpoints/\n`, "utf8");
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}

function formatShortTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
