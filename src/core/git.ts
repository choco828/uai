import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";

export async function isGitRepo(root: string): Promise<boolean> {
  try {
    await stat(join(root, ".git"));
    return true;
  } catch {
    return false;
  }
}

export function commitPaths(root: string, message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["add", "--", ".uai/prototype", ".uai/before", ".uai/port-queue.json"], { cwd: root }, (addError) => {
      if (addError) {
        reject(addError);
        return;
      }
      execFile("git", ["commit", "-m", message], { cwd: root }, (commitError, stdout, stderr) => {
        if (commitError) reject(new Error(stderr || stdout || commitError.message));
        else resolve(stdout);
      });
    });
  });
}
