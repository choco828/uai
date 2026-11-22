const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

interface Tag { name: string; start: number; end: number; closing: boolean; selfClosing: boolean }

function readTag(html: string, start: number): Tag | null {
  if (html[start] !== "<") return null;
  if (html.startsWith("<!--", start)) {
    const end = html.indexOf("-->", start + 4);
    return end < 0 ? { name: "#comment", start, end: html.length, closing: false, selfClosing: true } : { name: "#comment", start, end: end + 3, closing: false, selfClosing: true };
  }
  let quote = "";
  let index = start + 1;
  if (html[index] === "!") {
    const end = html.indexOf(">", index + 1);
    return end >= 0 ? { name: "#other", start, end: end + 1, closing: false, selfClosing: true } : null;
  }
  let end = -1;
  for (; index < html.length; index += 1) {
    const char = html[index];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === ">") { end = index + 1; break; }
  }
  if (end < 0) return null;
  const raw = html.slice(start + 1, end - 1).trim();
  const closing = raw.startsWith("/");
  const body = closing ? raw.slice(1) : raw;
  const match = /^([A-Za-z][A-Za-z0-9:-]*)/.exec(body);
  if (!match) return { name: "#other", start, end, closing: false, selfClosing: true };
  const name = match[1].toLowerCase();
  return { name, start, end, closing, selfClosing: /\/\s*$/.test(raw) };
}

function hasId(tagText: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)data-uai-id\\s*=\\s*(["'])${escaped}\\1`).test(tagText);
}

export function findElement(html: string, id: string): { start: number; end: number; outer: string } | null {
  const stack: string[] = [];
  let targetStart = -1;
  let targetStackDepth = -1;
  for (let index = 0; index < html.length;) {
    if (html[index] !== "<") { index += 1; continue; }
    if (html.startsWith("<!--", index)) {
      const end = html.indexOf("-->", index + 4);
      index = end < 0 ? html.length : end + 3;
      continue;
    }
    const tag = readTag(html, index);
    if (!tag) { index += 1; continue; }
    if (tag.name === "#comment" || tag.name === "#other") { index = tag.end; continue; }
    const raw = html.slice(tag.start, tag.end);
    if (tag.closing) {
      const closingIndex = stack.lastIndexOf(tag.name);
      if (closingIndex >= 0) {
        stack.splice(closingIndex);
      }
      if (targetStart >= 0 && closingIndex === targetStackDepth) {
        return { start: targetStart, end: tag.end, outer: html.slice(targetStart, tag.end) };
      }
    } else if (!tag.selfClosing && !VOID.has(tag.name)) {
      if (targetStart < 0 && hasId(raw, id)) {
        targetStart = tag.start;
        targetStackDepth = stack.length;
      }
      if (tag.name === "script" || tag.name === "style") {
        // 中身はタグとして数えない。閉じタグまで飛ばし、スタックにも積まない
        const close = new RegExp(`<\\/\\s*${tag.name}\\s*>`, "i").exec(html.slice(tag.end));
        const end = close ? tag.end + close.index + close[0].length : html.length;
        if (targetStart === tag.start) return { start: targetStart, end, outer: html.slice(targetStart, end) };
        index = end;
        continue;
      }
      stack.push(tag.name);
    } else if (targetStart < 0 && hasId(raw, id)) {
      return { start: tag.start, end: tag.end, outer: html.slice(tag.start, tag.end) };
    }
    index = tag.end;
  }
  return null;
}

export function replaceElement(html: string, id: string, replacement: string): string {
  const found = findElement(html, id);
  if (!found) throw new Error(`対象の要素が見つかりません: ${id}`);
  return html.slice(0, found.start) + replacement + html.slice(found.end);
}
