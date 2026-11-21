import { cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { getPaths } from "./paths.js";
import { loadConfig } from "./config.js";
import { readState } from "./state.js";
import { createSnapshot, replaceDirectoryContents } from "./snapshots.js";
import { isGitRepo, commitPaths } from "./git.js";
import { appendAdoption, rejectDoneInstructions } from "./porting/queue.js";

export interface AdoptResult {
  ok: true;
  snapshot: string;
  gitError?: string;
}

export async function adopt(root: string, summary?: string): Promise<AdoptResult> {
  const state = await readState(root);
  const now = new Date();
  await appendAdoption(root, {
    id: `${adoptionName(now)}-${Math.random().toString(36).slice(2, 10)}`,
    adoptedAt: now.toISOString(),
    fromSnapshot: state.activeSnapshot,
    summary
  });
  let gitError: string | undefined;
  const config = await loadConfig(root);
  if (config.adopt.gitCommit && await isGitRepo(root)) {
    try {
      await commitPaths(root, `uai: adopt ${summary || now.toISOString()}`);
    } catch (cause) {
      gitError = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const snapshot = await createSnapshot(root, now);
  return gitError ? { ok: true, snapshot: snapshot.name, gitError } : { ok: true, snapshot: snapshot.name };
}

export async function reject(root: string): Promise<{ ok: true }> {
  const paths = getPaths(root);
  const state = await readState(root);
  if (!state.activeSnapshot) throw new Error("有効なスナップショットがありません");
  const source = join(paths.snapshots, state.activeSnapshot);
  await mkdir(paths.snapshots, { recursive: true });
  const name = `rejected-${snapshotName(new Date())}`;
  await cp(paths.prototype, join(paths.snapshots, name), { recursive: true });
  await replaceDirectoryContents(source, paths.prototype);
  await rejectDoneInstructions(root);
  return { ok: true };
}

function adoptionName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, "0")}`;
}

function snapshotName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, "0")}`;
}
