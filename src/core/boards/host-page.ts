import { readFile } from "node:fs/promises";
import { dirname, join, posix, resolve } from "node:path";
import { readBoard, readPart } from "./store.js";

export async function hostPage(root: string, name: string, letter: string): Promise<string> {
  const board = await readBoard(root, name);
  const prototype = join(root, ".uai", "prototype");
  const screenPath = resolve(prototype, board.screen);
  let screen = "";
  try { screen = await readFile(screenPath, "utf8"); } catch { throw new Error("お題の画面ファイルが見つかりません"); }
  const base = `/pane/after/${board.screen.replace(/\\/g, "/").replace(/[^/]*$/, "")}`;
  const links = Array.from(screen.matchAll(/<link\b[^>]*\brel\s*=\s*(["'])stylesheet\1[^>]*>/gi))
    .map((match) => match[0])
    // 書き込み済みの案の CSS(uai-parts)は読まない。読むと、どのカードにも書き込んだ案の見た目が混ざる
    .filter((tag) => !/data-uai-part\s*=/.test(tag))
    .map((tag) => tag.replace(/\bhref\s*=\s*(["'])(.*?)\1/i, (_all, quote: string, href: string) => {
      const absolute = new URL(href, `http://uai.local${base}`).pathname;
      return `href=${quote}${absolute}${quote}`;
    }));
  const styles = Array.from(screen.matchAll(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)).map((match) => match[0]).join("");
  const part = await readPart(root, name, letter);
  const cssLink = `<link rel="stylesheet" href="/card-files/${encodeURIComponent(name)}/${encodeURIComponent(letter)}/part.css">`;
  const scripts = `<script src="/browser/runtime/debug-api.js"></script>\n<script type="module" src="/browser/runtime/card-runtime.js" data-uai-card="${escapeAttribute(name)}:${escapeAttribute(letter)}"></script>`;
  const partScript = part.js ? `\n<script src="/card-files/${encodeURIComponent(name)}/${encodeURIComponent(letter)}/part.js"></script>` : "";
  return `<!doctype html><html><head><meta charset="utf-8">${links.join("")}${styles}${cssLink}<style>body{margin:0;background:transparent}</style></head><body><div id="uai-card-root" style="width:${board.width}px">${part.html}</div>${scripts}${partScript}</body></html>`;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
