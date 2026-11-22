import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig } from "./config.js";
import { getPaths } from "./paths.js";
import { readState } from "./state.js";

export async function replaceDirectoryContents(src: string, dest: string): Promise<void> {
  await mkdir(dest, { recursive: true });
  const entries = await readdir(dest).catch((cause) => {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw cause;
  });
  await Promise.all(entries.map((entry) => rm(join(dest, entry), { recursive: true, force: true })));
  await cp(src, dest, { recursive: true });
}

export async function ensureBefore(root: string): Promise<void> {
  const paths = getPaths(root);
  if (await isDirectory(paths.before)) return;
  let source = paths.prototype;
  const state = await readState(root);
  // 旧版の state.json に書かれた名前は、日時の書式に合うものだけを信用する(パスの書き換えを防ぐ)
  if (state.activeSnapshot && /^\d{8}-\d{6}-\d{3}$/.test(state.activeSnapshot)) {
    const snapshot = join(paths.snapshots, state.activeSnapshot);
    if (await isDirectory(snapshot)) source = snapshot;
  }
  await cp(source, paths.before, { recursive: true });
}

export async function copyAfterToBefore(root: string): Promise<{ backup: string }> {
  await ensureBefore(root);
  const paths = getPaths(root);
  const backup = await backupDirectory(paths.before, "before", root);
  await replaceDirectoryContents(paths.prototype, paths.before);
  await enforceBackupLimit(root);
  return { backup };
}

export async function copyBeforeToAfter(root: string): Promise<{ backup: string }> {
  await ensureBefore(root);
  const paths = getPaths(root);
  const backup = await backupDirectory(paths.prototype, "after", root);
  await replaceDirectoryContents(paths.before, paths.prototype);
  await enforceBackupLimit(root);
  return { backup };
}

export function backupName(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const milliseconds = String(date.getMilliseconds()).padStart(3, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${milliseconds}`;
}

async function backupDirectory(source: string, side: "before" | "after", root: string): Promise<string> {
  const paths = getPaths(root);
  await mkdir(paths.backups, { recursive: true });
  const name = `${side}-${backupName()}`;
  await cp(source, join(paths.backups, name), { recursive: true });
  return name;
}

async function enforceBackupLimit(root: string): Promise<void> {
  const config = await loadConfig(root);
  const paths = getPaths(root);
  const entries = await readdir(paths.backups).catch((cause) => {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw cause;
  });
  const backups: string[] = [];
  for (const entry of entries) {
    if (!/^(before|after)-\d{8}-\d{6}-\d{3}$/.test(entry)) continue;
    const info = await stat(join(paths.backups, entry)).catch(() => null);
    if (info?.isDirectory()) backups.push(entry);
  }
  backups.sort((a, b) => b.localeCompare(a));
  await Promise.all(backups.slice(config.snapshots.max).map((entry) =>
    rm(join(paths.backups, entry), { recursive: true, force: true })
  ));
}

async function isDirectory(path: string): Promise<boolean> {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}
