import { loadConfig } from "./config.js";
import { copyAfterToBefore, copyBeforeToAfter, ensureBefore, replaceDirectoryContents } from "./sides.js";
import { createCheckpoint, resolveBeforeDir, selectBeforeCheckpoint } from "./checkpoints.js";
import { isGitRepo, commitPaths } from "./git.js";
import { appendAdoption, compareDirectories, rejectDoneInstructions } from "./porting/queue.js";
import { getPaths } from "./paths.js";
import { stat } from "node:fs/promises";

export interface AdoptResult {
  ok: true;
  side: "before" | "after";
  /** 前回採用した中身から変わっていて、移植の作業待ちに積んだか */
  queued: boolean;
  gitError?: string;
}

export interface AdoptOptions { side: "before" | "after"; summary?: string }

export async function adopt(root: string, options?: AdoptOptions | string): Promise<AdoptResult> {
  const normalized: AdoptOptions = typeof options === "string"
    ? { side: "after", summary: options }
    : options ?? { side: "after" };
  if (normalized.side !== "before" && normalized.side !== "after") throw new Error("採用側は before または after を指定してください");
  await ensureBefore(root);
  const paths = getPaths(root);
  const adoptedExists = await stat(paths.adopted).then((value) => value.isDirectory()).catch(() => false);
  // 初めての採用では、変更前を「前回採用した中身」とみなす(変更前を採用しても積まない)
  if (!adoptedExists) await replaceDirectoryContents(paths.before, paths.adopted);
  const oldDir = paths.adopted;

  const activeBeforeDir = await resolveBeforeDir(root);
  const usingCheckpoint = activeBeforeDir !== paths.before;
  const adoptedSideDir = normalized.side === "after" ? paths.prototype : paths.before;
  if (normalized.side === "after") {
    await copyAfterToBefore(root);
    await createCheckpoint(root, { name: normalized.summary, from: "after", source: "adopt" });
  } else {
    if (usingCheckpoint) await replaceDirectoryContents(activeBeforeDir, paths.before);
    await copyBeforeToAfter(root);
  }
  await selectBeforeCheckpoint(root, null);

  const changes = await compareDirectories(oldDir, adoptedSideDir);
  await replaceDirectoryContents(adoptedSideDir, paths.adopted);

  const now = new Date();
  const entry = await appendAdoption(root, {
    id: `${adoptionName(now)}-${Math.random().toString(36).slice(2, 10)}`,
    adoptedAt: now.toISOString(),
    fromSnapshot: null,
    summary: normalized.summary
  }, changes);
  let gitError: string | undefined;
  const config = await loadConfig(root);
  if (config.adopt.gitCommit && await isGitRepo(root)) {
    try {
      await commitPaths(root, `uai: adopt ${normalized.summary || now.toISOString()}`);
    } catch (cause) {
      gitError = cause instanceof Error ? cause.message : String(cause);
    }
  }
  const result: AdoptResult = { ok: true, side: normalized.side, queued: entry !== null };
  return gitError ? { ...result, gitError } : result;
}

export async function reject(root: string): Promise<{ ok: true; backup: string }> {
  const result = await copyBeforeToAfter(root);
  await rejectDoneInstructions(root);
  return { ok: true, backup: result.backup };
}

function adoptionName(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${String(date.getMilliseconds()).padStart(3, "0")}`;
}
