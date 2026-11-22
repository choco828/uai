import { findProjectRoot } from "../core/paths.js";
import { isRuntimeAlive, readRuntime } from "../core/runtime-file.js";
import { copyAfterToBefore } from "../core/sides.js";
import { reject } from "../core/adopt.js";
import { error, info } from "../core/log.js";

export async function copyToBeforeCommand(cwd: string = process.cwd()): Promise<string | null> {
  const root = findProjectRoot(cwd);
  if (!root) { error("uai init を先に実行してください"); return null; }
  try {
    if (await isRuntimeAlive(root)) {
      const runtime = await readRuntime(root);
      if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
      const response = await fetch(`http://127.0.0.1:${runtime.port}/api/copy-to-before`, { method: "POST" });
      const result = await response.json() as { backup?: string; error?: string };
      if (!response.ok || !result.backup) throw new Error(result.error || "変更前へのコピーに失敗しました");
      info(`変更後を変更前にコピーしました: ${result.backup}`);
      return result.backup;
    }
    const result = await copyAfterToBefore(root);
    info(`変更後を変更前にコピーしました: ${result.backup}`);
    return result.backup;
  } catch (cause) {
    error(`変更後を変更前にコピーできませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
    return null;
  }
}

export async function copyToAfterCommand(cwd: string = process.cwd()): Promise<string | null> {
  const root = findProjectRoot(cwd);
  if (!root) { error("uai init を先に実行してください"); return null; }
  try {
    if (await isRuntimeAlive(root)) {
      const runtime = await readRuntime(root);
      if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
      const response = await fetch(`http://127.0.0.1:${runtime.port}/api/reject`, { method: "POST" });
      const result = await response.json() as { ok?: boolean; backup?: string; error?: string };
      if (!response.ok || !result.ok || !result.backup) throw new Error(result.error || "変更前の内容への戻しに失敗しました");
      info(`変更前の内容に戻しました: ${result.backup}`);
      return result.backup;
    }
    const result = await reject(root);
    info(`変更前の内容に戻しました: ${result.backup}`);
    return result.backup;
  } catch (cause) {
    error(`変更前の内容に戻せませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
    return null;
  }
}
