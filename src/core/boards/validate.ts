import { findElement } from "./html-splice.js";

export interface VariantFiles { html: string; css?: string; js?: string }

export const MAX_PART_BYTES = 200 * 1024;

export function validateVariant(target: string, files: VariantFiles): void {
  for (const [name, text] of [["part.html", files.html], ["part.css", files.css], ["part.js", files.js]] as const) {
    if (text !== undefined && Buffer.byteLength(text, "utf8") > MAX_PART_BYTES) throw new Error(`${name} は 200KB 以下にしてください`);
  }
  if (!files.html.trim()) throw new Error("part.html が空です");
  if (/<\/?(html|head|body)\b/i.test(files.html)) throw new Error("part.html に html、head、body を含められません");
  const first = firstElement(files.html);
  if (!first) throw new Error("part.html のルート要素がありません");
  if (!first.endOnly) throw new Error("part.html にルート要素が一つだけ必要です");
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const idPattern = new RegExp(`(?:^|\\s)data-uai-id\\s*=\\s*(["'])${escaped}\\1`);
  if (!idPattern.test(first.raw)) throw new Error(`part.html のルート要素に data-uai-id="${target}" が必要です`);
  if (textAfterRoot(files.html, first.end) !== "") throw new Error("part.html にルート要素が2つ以上あります");
  if (files.css) validateCss(files.css, target);
}

interface FirstElement { raw: string; end: number; endOnly: boolean }

function firstElement(html: string): FirstElement | null {
  let index = 0;
  while (index < html.length) {
    const text = html.slice(index).match(/^\s*/);
    index += text?.[0].length ?? 0;
    if (html.startsWith("<!--", index)) {
      const close = html.indexOf("-->", index + 4);
      if (close < 0) return null;
      index = close + 3;
      continue;
    }
    if (html[index] !== "<") return null;
    let quote = "";
    let end = -1;
    for (let cursor = index + 1; cursor < html.length; cursor += 1) {
      const char = html[cursor];
      if (quote) { if (char === quote) quote = ""; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === ">") { end = cursor + 1; break; }
    }
    if (end < 0) return null;
    const raw = html.slice(index, end);
    if (/^<\//.test(raw)) return null;
    const closing = matchingClose(html, raw, end);
    return closing ? { raw, end: closing, endOnly: true } : raw.endsWith("/>") ? { raw, end, endOnly: true } : { raw, end: end, endOnly: false };
  }
  return null;
}

function matchingClose(html: string, startTag: string, from: number): number | null {
  const match = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(startTag);
  if (!match) return null;
  const name = match[1];
  if (/\/\s*>$/.test(startTag)) return from;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let depth = 1;
  let index = from;
  const open = new RegExp(`<${escaped}\\b`, "ig");
  const close = new RegExp(`<\\/\\s*${escaped}\\s*>`, "ig");
  while (index < html.length) {
    open.lastIndex = index;
    close.lastIndex = index;
    const nextOpen = open.exec(html);
    const nextClose = close.exec(html);
    if (!nextClose) return null;
    if (nextOpen && nextOpen.index < nextClose.index) { depth += 1; index = nextOpen.index + nextOpen[0].length; }
    else { depth -= 1; if (depth === 0) return nextClose.index + nextClose[0].length; index = nextClose.index + nextClose[0].length; }
  }
  return null;
}

function textAfterRoot(html: string, end: number): string {
  const tail = html.slice(end).replace(/<!--[\s\S]*?-->/g, "");
  for (let index = 0; index < tail.length; index += 1) {
    if (tail[index] !== "<") continue;
    if (tail.startsWith("<!", index) || tail.startsWith("</", index) === false) {
      if (/^<\s*[A-Za-z]/.test(tail.slice(index))) return "element";
    }
  }
  return "";
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function splitCssTop(css: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index < css.length; index += 1) {
    const char = css[index];
    if (quote) { if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) { parts.push(css.slice(start, index + 1).trim()); start = index + 1; }
    }
  }
  const rest = css.slice(start).trim();
  if (rest) parts.push(rest);
  return parts;
}

function splitTopComma(text: string): string[] {
  const result: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) { if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) { result.push(text.slice(start, index).trim()); start = index + 1; }
  }
  result.push(text.slice(start).trim());
  return result;
}

export function validateCss(css: string, target: string): void {
  if (/@import\b/i.test(css)) throw new Error("CSS に @import を含められません");
  validateCssBlock(stripCssComments(css), target);
}

function validateCssBlock(css: string, target: string): void {
  for (const block of splitCssTop(css)) {
    if (!block) continue;
    const brace = block.indexOf("{");
    if (brace < 0) continue;
    const header = block.slice(0, brace).trim();
    const body = block.slice(brace + 1, -1);
    if (/^@keyframes\b/i.test(header) || /^@-[\w]+-keyframes\b/i.test(header) || /^@font-face\b/i.test(header)) continue;
    if (/^@(media|supports|container)\b/i.test(header)) { validateCssBlock(body, target); continue; }
    if (/^@/.test(header)) throw new Error("この @規則は使えません");
    for (const selector of splitTopComma(header)) {
      const prefixDouble = `[data-uai-id="${target}"]`;
      const prefixSingle = `[data-uai-id='${target}']`;
      if (!selector.startsWith(prefixDouble) && !selector.startsWith(prefixSingle)) {
        throw new Error(`CSS セレクタは [data-uai-id="${target}"] で始めてください`);
      }
    }
  }
}
