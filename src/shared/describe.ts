export interface ElementInfo {
  id?: string;
  target?: string;
  tag: string;
  text?: string;
  box: [number, number, number, number];
  style: Record<string, string>;
}

export const STYLE_KEYS = [
  "display", "position", "top", "left", "right", "bottom", "width", "height",
  "flex-direction", "justify-content", "align-items", "flex-wrap", "gap", "padding", "margin", "overflow",
  "color", "background-color", "font-size", "font-weight", "line-height", "text-align",
  "border", "border-radius", "box-shadow", "opacity", "transition", "animation"
] as const;

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): [number, number, number, number] {
  const left = Math.round(Math.min(x1, x2));
  const top = Math.round(Math.min(y1, y2));
  return [left, top, Math.round(Math.abs(x2 - x1)), Math.round(Math.abs(y2 - y1))];
}

export function isClick(rect: [number, number, number, number]): boolean {
  return rect[2] < 4 && rect[3] < 4;
}

export function filterStyles(computed: Record<string, string>, tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const blocks = new Set(["div", "section", "header", "main", "p", "h1", "h2", "h3", "h4", "h5", "h6"]);
  const inlines = new Set(["span", "a", "button", "input", "label"]);
  for (const key of STYLE_KEYS) {
    const value = (computed[key] || "").trim();
    if (!value) continue;
    if (["none", "normal", "auto", "static", "visible", "nowrap", "1"].includes(value)) continue;
    if (value === "rgba(0, 0, 0, 0)") continue;
    if (/^0(?:px)?(?: 0(?:px)?){0,3}$/.test(value)) continue;
    if (key === "font-weight" && value === "400") continue;
    if (key === "text-align" && value === "start") continue;
    if (key === "opacity" && value === "1") continue;
    if (key === "transition" && (value === "all 0s ease 0s" || /^all 0s/.test(value))) continue;
    if (key === "animation" && (value === "none 0s ease 0s 1 normal none running" || /^none 0s/.test(value))) continue;
    if (key === "display") {
      const expected = blocks.has(tag) ? "block" : inlines.has(tag) ? "inline-block" : null;
      if (expected && (value === expected || (tag === "button" && value === "flow-root"))) continue;
      if (["span", "a"].includes(tag) && value === "inline") continue;
    }
    result[key] = value;
  }
  return result;
}

export function tokenize(style: Record<string, string>, tokens: Record<string, string>): Record<string, string> {
  const entries = Object.entries(tokens);
  return Object.fromEntries(Object.entries(style).map(([key, value]) => {
    const found = entries.find(([, resolved]) => resolved === value);
    return [key, found ? `var(${found[0]})` : value];
  }));
}

export function pickElements(candidates: Array<{ info: ElementInfo; depth: number }>, rect: [number, number, number, number], limit = 20): ElementInfo[] {
  const [x, y, width, height] = rect;
  const right = x + width;
  const bottom = y + height;
  const contained = candidates.filter(({ info }) => {
    if (!info.id) return false;
    const [bx, by, bw, bh] = info.box;
    return bx >= x && by >= y && bx + bw <= right && by + bh <= bottom;
  }).sort((a, b) => a.depth - b.depth).slice(0, limit).map(({ info }) => info);
  if (contained.length) return contained;
  const intersecting = candidates.filter(({ info }) => {
    const [bx, by, bw, bh] = info.box;
    return bx < right && bx + bw > x && by < bottom && by + bh > y;
  }).sort((a, b) => {
    const areaA = a.info.box[2] * a.info.box[3];
    const areaB = b.info.box[2] * b.info.box[3];
    return areaA - areaB || a.depth - b.depth;
  });
  return intersecting[0]?.info.id ? [intersecting[0].info] : [];
}
