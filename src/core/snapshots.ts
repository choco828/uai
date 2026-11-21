import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { getPaths } from "./paths.js";
import { loadConfig } from "./config.js";
import { readState, writeState } from "./state.js";

export interface SnapshotInfo {
  name: string;
  createdAt: string;
}

export function snapshotName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const ms = String(date.getMilliseconds()).padStart(3, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${ms}`;
}

export async function createSnapshot(root: string, date = new Date()): Promise<SnapshotInfo> {
  const paths = getPaths(root);
  const name = snapshotName(date);
  const destination = join(paths.snapshots, name);
  await mkdir(paths.snapshots, { recursive: true });
  await cp(paths.prototype, destination, { recursive: true });
  await writeState(root, { activeSnapshot: name });
  await enforceSnapshotLimit(root);
  return { name, createdAt: date.toISOString() };
}

export async function listSnapshots(root: string): Promise<SnapshotInfo[]> {
  const paths = getPaths(root);
  let names: string[] = [];
  try {
    names = await readdir(paths.snapshots);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  const snapshots: SnapshotInfo[] = [];
  for (const name of names) {
    if (name.startsWith("rejected-")) continue;
    const info = await stat(join(paths.snapshots, name)).catch(() => null);
    if (info?.isDirectory()) snapshots.push({ name, createdAt: snapshotNameToDate(name) });
  }
  return snapshots.sort((a, b) => a.name.localeCompare(b.name));
}

function snapshotNameToDate(name: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})$/.exec(name);
  if (!match) return "";
  const [, y, mo, d, h, mi, s, ms] = match;
  return new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Number(ms)).toISOString();
}

export async function enforceSnapshotLimit(root: string): Promise<void> {
  const config = await loadConfig(root);
  const state = await readState(root);
  const snapshots = await listSnapshots(root);
  const excess = snapshots.length - config.snapshots.max;
  if (excess <= 0) return;
  for (const snapshot of snapshots) {
    if (snapshot.name === state.activeSnapshot) continue;
    await rm(join(getPaths(root).snapshots, snapshot.name), { recursive: true, force: true });
    if ((await listSnapshots(root)).length <= config.snapshots.max) break;
  }
}

export async function activateSnapshot(root: string, name: string): Promise<void> {
  const destination = join(getPaths(root).snapshots, name);
  try {
    await stat(destination);
  } catch {
    throw new Error(`スナップショットが見つかりません: ${name}`);
  }
  await writeState(root, { activeSnapshot: name });
}

export async function restoreSnapshot(root: string): Promise<void> {
  const state = await readState(root);
  if (!state.activeSnapshot) throw new Error("有効なスナップショットがありません");
  const paths = getPaths(root);
  await replaceDirectoryContents(join(paths.snapshots, state.activeSnapshot), paths.prototype);
}

export async function replaceDirectoryContents(src: string, dest: string): Promise<void> {
  await mkdir(dest, { recursive: true });
  let entries: string[] = [];
  try {
    entries = await readdir(dest);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
  await Promise.all(entries.map((entry) => rm(join(dest, entry), { recursive: true, force: true })));
  await cp(src, dest, { recursive: true });
}
