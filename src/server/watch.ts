import { existsSync, watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

export interface DirectoryWatcher {
  close(): void;
  /** 今の内容を通知済みとして扱う(呼び出し側が自分で再読み込みを送るとき、監視からの二重の通知を防ぐ) */
  markNotified(): Promise<void>;
}

const DEBOUNCE_MS = 150;
/** イベントが途切れなく続いても、この時間が経てば通知する */
const MAX_WAIT_MS = 1000;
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
 * フォルダ(変更前・変更後)の変更を監視する。fs.watch(recursive)を主にし、
 * Windows で取りこぼす場合に備えて、内容の署名を比べるポーリングを併用する。
 * 通知は「前回通知したときと内容の署名が変わったとき」だけ行う(fs.watch とポーリングが同じ変更を二重に通知しないように)。
 */
export function watchDirectory(path: string, callback: () => void): DirectoryWatcher {
  let closed = false;
  let watcher: FSWatcher | null = null;
  let debounce: NodeJS.Timeout | undefined;
  let retry: NodeJS.Timeout | undefined;
  /** 最後に通知した(または監視開始時の)内容の署名。null はフォルダが無い状態 */
  let notified: string | null = null;
  let initialized = false;
  let polling = false;
  let firstPending = 0;

  const deliver = async (): Promise<void> => {
    if (closed) return;
    let next: string;
    try { next = await directorySignature(path); } catch { return; }
    if (next === notified) return;
    notified = next;
    callback();
  };

  const notify = (): void => {
    const now = Date.now();
    if (!debounce) firstPending = now;
    else clearTimeout(debounce);
    const wait = Math.max(0, Math.min(DEBOUNCE_MS, firstPending + MAX_WAIT_MS - now));
    debounce = setTimeout(() => {
      debounce = undefined;
      void deliver();
    }, wait);
  };

  const stopWatcher = (): void => {
    watcher?.close();
    watcher = null;
  };

  const poll = async (): Promise<void> => {
    if (polling) return;
    polling = true;
    try {
      const next = await directorySignature(path);
      if (!watcher && !retry) startWatcher();
      if (!initialized) {
        initialized = true;
        notified = next;
      } else if (next !== notified) {
        notify();
      }
    } catch {
      // フォルダが無い。戻ってきたら変更として通知する
      initialized = true;
      notified = null;
    } finally {
      polling = false;
    }
  };

  const startWatcher = (): void => {
    retry = undefined;
    if (closed) return;
    try {
      watcher = watch(path, { recursive: true }, () => {
        // Windows では監視中のフォルダが消えると rename イベントが止まらずに出続ける。
        // 監視を止めてポーリングに任せ、フォルダが戻ったら poll から監視を再開する
        if (!existsSync(path)) {
          stopWatcher();
          return;
        }
        notify();
      });
      watcher.on("error", () => {
        stopWatcher();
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
      stopWatcher();
    },
    async markNotified(): Promise<void> {
      if (debounce) {
        clearTimeout(debounce);
        debounce = undefined;
      }
      try {
        notified = await directorySignature(path);
        initialized = true;
      } catch {
        notified = null;
      }
    }
  };
}
