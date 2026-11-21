import { watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

export interface PrototypeWatcher {
  close(): void;
}

const DEBOUNCE_MS = 150;
const POLL_MS = 300;
const RETRY_MS = 1000;
/** これより小さいファイルは中身のハッシュも署名に含める(mtime の粒度で同じサイズの書き換えを取りこぼさないため) */
const HASH_LIMIT_BYTES = 256 * 1024;

async function fileSignature(path: string, name: string): Promise<string> {
  try {
    const info = await stat(path);
    if (info.size > HASH_LIMIT_BYTES) return `${name}:${info.mtimeMs}:${info.size}`;
    const digest = createHash("sha1").update(await readFile(path)).digest("hex");
    return `${name}:${info.size}:${digest}`;
  } catch {
    return `${name}:missing`;
  }
}

async function directorySignature(path: string): Promise<string> {
  const items = await readdir(path, { recursive: true, withFileTypes: true });
  const files = items.filter((item) => item.isFile());
  const entries = await Promise.all(files.map((item) => {
    const full = join(item.parentPath, item.name);
    return fileSignature(full, full.slice(path.length));
  }));
  return entries.sort().join("|");
}

/**
 * prototype の変更を監視する。fs.watch(recursive)を主にし、
 * Windows で取りこぼす場合に備えて、内容の署名を比べるポーリングを併用する。
 */
export function watchPrototype(path: string, callback: (pane: "after") => void): PrototypeWatcher {
  let closed = false;
  let watcher: FSWatcher | null = null;
  let debounce: NodeJS.Timeout | undefined;
  let retry: NodeJS.Timeout | undefined;
  let lastSignature: string | null = null;
  let polling = false;

  const notify = (): void => {
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => callback("after"), DEBOUNCE_MS);
  };

  const poll = async (): Promise<void> => {
    if (polling) return;
    polling = true;
    try {
      const next = await directorySignature(path);
      if (lastSignature !== null && next !== lastSignature) notify();
      lastSignature = next;
    } catch {
      lastSignature = null;
    } finally {
      polling = false;
    }
  };

  const startWatcher = (): void => {
    if (closed) return;
    try {
      watcher = watch(path, { recursive: true }, () => notify());
      watcher.on("error", () => {
        watcher?.close();
        watcher = null;
        retry = setTimeout(startWatcher, RETRY_MS);
      });
    } catch {
      watcher = null;
      retry = setTimeout(startWatcher, RETRY_MS);
    }
  };

  void poll();
  const pollTimer = setInterval(() => void poll(), POLL_MS);
  startWatcher();

  return {
    close(): void {
      closed = true;
      clearInterval(pollTimer);
      if (debounce) clearTimeout(debounce);
      if (retry) clearTimeout(retry);
      watcher?.close();
    }
  };
}
