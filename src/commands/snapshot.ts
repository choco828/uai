import { findProjectRoot } from "../core/paths.js";
import { isRuntimeAlive, readRuntime } from "../core/runtime-file.js";
import { createSnapshot, SnapshotInfo } from "../core/snapshots.js";
import { error, info } from "../core/log.js";

export async function snapshotCommand(cwd: string = process.cwd()): Promise<string | null> {
  const root = findProjectRoot(cwd);
  if (!root) { error("uai init を先に実行してください"); return null; }
  try {
    if (await isRuntimeAlive(root)) {
      const runtime = await readRuntime(root);
      if (!runtime) throw new Error("サーバーの実行情報を取得できませんでした");
      const response = await fetch(`http://127.0.0.1:${runtime.port}/api/snapshot`, { method: "POST" });
      const result = await response.json() as SnapshotInfo;
      if (!response.ok) throw new Error((result as unknown as { error?: string }).error || "スナップショットを作成できませんでした");
      info(`スナップショットを作成しました: ${result.name}`);
      return result.name;
    }
    const result = await createSnapshot(root);
    info(`スナップショットを作成しました: ${result.name}`);
    return result.name;
  } catch (cause) {
    error(`スナップショットを作成できませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
    return null;
  }
}
