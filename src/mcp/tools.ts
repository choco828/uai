import { findProjectRoot, getPaths } from "../core/paths.js";
import { openProject } from "../commands/open.js";
import { isRuntimeAlive, readRuntime } from "../core/runtime-file.js";
import { createSnapshot } from "../core/snapshots.js";
import { readInstructions, setInstructionStatus, InstructionStatus } from "../core/instructions.js";
import { readFile } from "node:fs/promises";
import { readState } from "../core/state.js";
import { loadConfig } from "../core/config.js";
import { listSnapshots } from "../core/snapshots.js";
import { instructionsToYaml } from "../shared/instruction-yaml.js";

export interface ToolResult<T> { ok: true; value: T }

export async function mcpOpen(cwd = process.cwd(), noBrowser = false): Promise<{ url: string }> {
  return openProject(cwd, noBrowser);
}

export async function mcpStatus(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const runtime = await readRuntime(root);
  const alive = await isRuntimeAlive(root);
  const state = await readState(root);
  const snapshots = await listSnapshots(root);
  const config = await loadConfig(root);
  return {
    running: alive,
    url: alive && runtime ? `http://127.0.0.1:${runtime.port}/` : null,
    activeSnapshot: state.activeSnapshot,
    snapshotCount: snapshots.length,
    target: config.target
  };
}

export async function mcpSnapshot(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  if (await isRuntimeAlive(root)) {
    const runtime = await readRuntime(root);
    if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/snapshot`, { method: "POST" });
    const value = await response.json() as { name?: string; error?: string };
    if (!response.ok || !value.name) throw new Error(value.error || "スナップショットを作成できませんでした");
    return { name: value.name };
  }
  const value = await createSnapshot(root);
  return { name: value.name };
}

export async function mcpGetInstructions(cwd = process.cwd(), status?: InstructionStatus, format?: "yaml" | "json") {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const items = await readInstructions(root);
  const selectedStatus = status || "pending";
  const itemsForStatus = items.filter((item) => item.status === selectedStatus);
  if (format === "json") return itemsForStatus;
  if (format === "yaml") {
    if (!itemsForStatus.length) return selectedStatus === "pending" ? "未対応の指示はありません" : "該当する指示はありません";
    return instructionsToYaml(itemsForStatus);
  }
  return itemsForStatus;
}

export async function mcpSetInstructionStatus(cwd: string, id: string, status: InstructionStatus) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  if (await isRuntimeAlive(root)) {
    const runtime = await readRuntime(root);
    if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/instructions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status })
    });
    const value = await response.json() as { error?: string };
    if (!response.ok) throw new Error(value.error || "指示の状態を変更できませんでした");
    return value;
  }
  return setInstructionStatus(root, id, status);
}

export async function mcpPortQueue(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  try { return JSON.parse(await readFile(getPaths(root).portQueue, "utf8")); }
  catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`移植キューを読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}
