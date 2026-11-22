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
    Promise.all([
      stat(join(root, ".uai", "prototype")).then(() => true).catch(() => false),
      stat(join(root, ".uai", "before")).then(() => true).catch(() => false),
      stat(join(root, ".uai", "canvas.json")).then(() => true).catch(() => false),
      stat(join(root, ".uai", "port-queue.json")).then(() => true).catch(() => false),
      stat(join(root, ".uai", "boards")).then(() => true).catch(() => false),
      stat(join(root, ".uai", "canvas-assets")).then(() => true).catch(() => false)
    ]).then(([prototype, before, canvas, queue, boards, assets]) => {
      const paths = [
        ...(prototype ? [".uai/prototype"] : []),
        ...(before ? [".uai/before"] : []),
        ...(canvas ? [".uai/canvas.json"] : []),
        ...(queue ? [".uai/port-queue.json"] : []),
        ...(boards ? [".uai/boards"] : []),
        ...(assets ? [".uai/canvas-assets"] : [])
      ];
      if (paths.length === 0) return reject(new Error("コミット対象がありません"));
      execFile("git", ["add", "--", ...paths], { cwd: root }, (addError) => {
      if (addError) {
        reject(addError);
        return;
      }
      execFile("git", ["commit", "-m", message], { cwd: root }, (commitError, stdout, stderr) => {
        if (commitError) reject(new Error(stderr || stdout || commitError.message));
        else resolve(stdout);
      });
      });
    }).catch(reject);
  });
}
