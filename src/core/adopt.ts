import { loadConfig } from "./config.js";
import { copyAfterToBefore, copyBeforeToAfter, ensureBefore } from "./sides.js";
import { isGitRepo, commitPaths } from "./git.js";
import { appendAdoption, rejectDoneInstructions } from "./porting/queue.js";

export interface AdoptResult {
  ok: true;
  gitError?: string;
}

export async function adopt(root: string, summary?: string): Promise<AdoptResult> {
  await ensureBefore(root);
  const now = new Date();
  await appendAdoption(root, {
    id: `${adoptionName(now)}-${Math.random().toString(36).slice(2, 10)}`,
    adoptedAt: now.toISOString(),
    fromSnapshot: null,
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
  await copyAfterToBefore(root);
  return gitError ? { ok: true, gitError } : { ok: true };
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
