import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve } from "node:path";
import { readBoard, readPart, setAppliedLetter } from "./store.js";
import { replaceElement } from "./html-splice.js";

export async function applyVariant(root: string, name: string, letter: string): Promise<void> {
  const board = await readBoard(root, name);
  const prototype = join(root, ".uai", "prototype");
  const screenPath = resolve(prototype, board.screen);
  let html: string;
  try { html = await readFile(screenPath, "utf8"); } catch { throw new Error("prototype の画面ファイルが見つかりません"); }
  const part = await readPart(root, name, letter);
  html = replaceElement(html, board.target, part.html);
  const partsDir = join(prototype, "uai-parts");
  await mkdir(partsDir, { recursive: true });
  await writeFile(join(partsDir, `${name}.css`), part.css, "utf8");

  const screenDir = dirname(screenPath);
  const cssHref = toHref(relative(screenDir, join(partsDir, `${name}.css`)));
  html = ensureLink(html, board.name, cssHref, "stylesheet");
  if (part.js) {
    await writeFile(join(partsDir, `${name}.js`), part.js, "utf8");
    const jsHref = toHref(relative(screenDir, join(partsDir, `${name}.js`)));
    html = ensureLink(html, board.name, jsHref, "script");
  } else {
    await rm(join(partsDir, `${name}.js`), { force: true });
    html = removePartTag(html, board.name);
  }
  await writeFile(screenPath, html, "utf8");
  await setAppliedLetter(root, name, letter === "original" ? null : letter);
}

function toHref(value: string): string { return value.split(/[\\\\/]/).join("/"); }

function ensureLink(html: string, name: string, href: string, type: "stylesheet" | "script"): string {
  const attr = `data-uai-part="${name}"`;
  if (type === "stylesheet" && new RegExp(`<link\\b[^>]*${attr}[^>]*>`, "i").test(html)) {
    return html.replace(new RegExp(`<link\\b[^>]*data-uai-part="${name}"[^>]*>`, "i"), (tag) => {
      const updated = /\bhref\s*=\s*(["'])[^"']*\1/i.test(tag)
        ? tag.replace(/\bhref\s*=\s*(["'])[^"']*\1/i, `href="${href}"`)
        : tag.replace(/>$/, ` href="${href}" >`);
      return updated;
    });
  }
  if (type === "script" && new RegExp(`<script\\b[^>]*${attr}[^>]*>`, "i").test(html)) {
    return html.replace(new RegExp(`<script\\b[^>]*${attr}[^>]*>`, "i"), `<script src="${href}" ${attr} defer></script>`);
  }
  const tag = type === "stylesheet"
    ? `<link rel="stylesheet" href="${href}" ${attr}>`
    : `<script src="${href}" ${attr} defer></script>`;
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `${tag}</head>`);
  return `${tag}${html}`;
}

function removePartTag(html: string, name: string): string {
  return html
    .replace(new RegExp(`<script\\b[^>]*data-uai-part="${name}"[^>]*>\\s*<\\/script\\s*>`, "gi"), "")
    .replace(new RegExp(`<script\\b[^>]*data-uai-part="${name}"[^>]*>`, "gi"), "");
}
