import { findProjectRoot } from "../core/paths.js";
import { openProject } from "../commands/open.js";
import { isRuntimeAlive, readRuntime } from "../core/runtime-file.js";
import { copyAfterToBefore, ensureBefore } from "../core/sides.js";
import { readInstructions, setInstructionStatus, InstructionStatus } from "../core/instructions.js";
import { loadConfig } from "../core/config.js";
import { reject } from "../core/adopt.js";
import { getPaths } from "../core/paths.js";
import { instructionsToYaml } from "../shared/instruction-yaml.js";
import { mcpPortQueue as listPortQueue } from "../core/porting/mcp-tools.js";
import { readDebugValues } from "../core/debug-values.js";

export interface ToolResult<T> { ok: true; value: T }

export async function mcpOpen(cwd = process.cwd(), noBrowser = false): Promise<{ url: string }> {
  return openProject(cwd, noBrowser);
}

export async function mcpStatus(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const runtime = await readRuntime(root);
  const alive = await isRuntimeAlive(root);
  await ensureBefore(root);
  const paths = getPaths(root);
  const config = await loadConfig(root);
  return {
    running: alive,
    url: alive && runtime ? `http://127.0.0.1:${runtime.port}/` : null,
    beforeDir: paths.before,
    afterDir: paths.prototype,
    target: config.target
  };
}

export async function mcpCopyAfterToBefore(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  if (await isRuntimeAlive(root)) {
    const runtime = await readRuntime(root);
    if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/copy-to-before`, { method: "POST" });
    const value = await response.json() as { backup?: string; error?: string };
    if (!response.ok || !value.backup) throw new Error(value.error || "変更前へのコピーに失敗しました");
    return { backup: value.backup };
  }
  return copyAfterToBefore(root);
}

export async function mcpCopyBeforeToAfter(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  if (await isRuntimeAlive(root)) {
    const runtime = await readRuntime(root);
    if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
    const response = await fetch(`http://127.0.0.1:${runtime.port}/api/reject`, { method: "POST" });
    const value = await response.json() as { ok?: boolean; backup?: string; error?: string };
    if (!response.ok || !value.ok) throw new Error(value.error || "変更前の内容への戻しに失敗しました");
    return { backup: value.backup };
  }
  return reject(root);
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

export async function mcpPortQueue(cwd = process.cwd(), all = false) { return listPortQueue(cwd, all); }

export async function mcpGetDebugValues(cwd = process.cwd()) {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  return readDebugValues(root);
}

export const mcpSnapshot = mcpCopyAfterToBefore;
