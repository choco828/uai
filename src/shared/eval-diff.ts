import type { ElementInfo } from "./describe.js";

export type Box = [number, number, number, number];
export interface EvalIssue { kind: string; id: string; detail: string }
export interface EvalAnimation { id?: string; property: string; duration: number; easing: string }
export interface EvalElement extends ElementInfo { id: string; visible: boolean }
export interface CollectedState {
  elements: EvalElement[]; issues: EvalIssue[]; animations: EvalAnimation[];
  viewport: { width: number; height: number };
}
export interface CaptureDiff {
  added: EvalElement[]; removed: EvalElement[];
  styleChanges: Array<{ id: string; property: string; from?: string; to?: string }>;
  boxChanges: Array<{ id: string; from: Box; to: Box }>;
  textChanges: Array<{ id: string; from?: string; to?: string }>;
  newIssues: EvalIssue[]; resolvedIssues: EvalIssue[];
  animationChanges: Array<{ id?: string; property: string; from?: EvalAnimation; to?: EvalAnimation }>;
  changedRegion: Box | null;
}

export type Color = { r: number; g: number; b: number; a: number };

export function parseColor(value: string): Color | null {
  const text = value.trim().toLowerCase();
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(text);
  if (hex) {
    let digits = hex[1];
    if (digits.length <= 4) digits = [...digits].map((part) => part + part).join("");
    const alpha = digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1;
    return { r: parseInt(digits.slice(0, 2), 16), g: parseInt(digits.slice(2, 4), 16), b: parseInt(digits.slice(4, 6), 16), a: alpha };
  }
  const rgb = /^rgba?\((.+)\)$/.exec(text);
  if (!rgb) return null;
  const parts = rgb[1].split(/[\s,\/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (part: string) => part.endsWith("%") ? Math.round(Math.min(255, Math.max(0, parseFloat(part) * 2.55))) : Math.min(255, Math.max(0, parseFloat(part)));
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  const values = parts.slice(0, 3).map(channel);
  if ([...values, alpha].some((part) => !Number.isFinite(part))) return null;
  return { r: values[0], g: values[1], b: values[2], a: Math.min(1, Math.max(0, alpha)) };
}

export function contrastRatio(foreground: string | Color, background: string | Color): number {
  const fg = asColor(foreground);
  const bg = asColor(background);
  if (!fg || !bg) return 1;
  const composite = fg.a < 1 ? blend(fg, bg) : fg;
  const lighter = Math.max(luminance(composite), luminance(bg));
  const darker = Math.min(luminance(composite), luminance(bg));
  return (lighter + 0.05) / (darker + 0.05);
}

export function overlapRatio(a: Box, b: Box): number {
  const width = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]));
  const height = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  const smaller = Math.min(a[2] * a[3], b[2] * b[3]);
  return smaller > 0 ? width * height / smaller : 0;
}

export function diffStates(before: CollectedState, after: CollectedState): CaptureDiff {
  const beforeById = new Map(before.elements.map((element) => [element.id, element]));
  const afterById = new Map(after.elements.map((element) => [element.id, element]));
  const added = after.elements.filter((element) => !beforeById.has(element.id));
  const removed = before.elements.filter((element) => !afterById.has(element.id));
  const styleChanges: CaptureDiff["styleChanges"] = [];
  const boxChanges: CaptureDiff["boxChanges"] = [];
  const textChanges: CaptureDiff["textChanges"] = [];
  for (const [id, old] of beforeById) {
    const next = afterById.get(id);
    if (!next) continue;
    compareStyles(id, old.style, next.style, styleChanges);
    if (old.box.some((value, index) => Math.abs(value - next.box[index]) > 1)) boxChanges.push({ id, from: old.box, to: next.box });
    if (old.text !== next.text) textChanges.push({ id, from: old.text, to: next.text });
  }
  const newIssues = unmatchedIssues(after.issues, before.issues);
  const resolvedIssues = unmatchedIssues(before.issues, after.issues);
  const animationChanges = compareAnimations(before.animations, after.animations);
  const changedIds = new Set([...added, ...removed].map((element) => element.id));
  for (const item of [...styleChanges, ...boxChanges, ...textChanges, ...newIssues, ...resolvedIssues, ...animationChanges]) if (item.id) changedIds.add(item.id);
  const changed = [...changedIds].map((id) => afterById.get(id) || beforeById.get(id)).filter((item): item is EvalElement => Boolean(item));
  return { added, removed, styleChanges, boxChanges, textChanges, newIssues, resolvedIssues, animationChanges, changedRegion: regionFor(changed.map((item) => item.box), after.viewport) };
}

function compareStyles(id: string, before: Record<string, string>, after: Record<string, string>, output: CaptureDiff["styleChanges"]): void {
  for (const property of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[property] !== after[property]) output.push({ id, property, from: before[property], to: after[property] });
  }
}

function unmatchedIssues(left: EvalIssue[], right: EvalIssue[]): EvalIssue[] {
  const keys = new Set(right.map((item) => `${item.kind}\0${item.id}`));
  return left.filter((item) => !keys.has(`${item.kind}\0${item.id}`));
}

function compareAnimations(before: EvalAnimation[], after: EvalAnimation[]): CaptureDiff["animationChanges"] {
  const key = (item: EvalAnimation) => `${item.id || ""}\0${item.property}`;
  const oldMap = new Map(before.map((item) => [key(item), item]));
  const newMap = new Map(after.map((item) => [key(item), item]));
  return [...new Set([...oldMap.keys(), ...newMap.keys()])].flatMap((idKey) => {
    const from = oldMap.get(idKey);
    const to = newMap.get(idKey);
    if (from && to && from.duration === to.duration && from.easing === to.easing) return [];
    const current = to || from!;
    return [{ id: current.id, property: current.property, ...(from ? { from } : {}), ...(to ? { to } : {}) }];
  });
}

function regionFor(boxes: Box[], viewport: { width: number; height: number }): Box | null {
  if (!boxes.length) return null;
  const left = Math.max(0, Math.min(...boxes.map((box) => box[0])) - 16);
  const top = Math.max(0, Math.min(...boxes.map((box) => box[1])) - 16);
  const right = Math.min(viewport.width, Math.max(...boxes.map((box) => box[0] + box[2])) + 16);
  const bottom = Math.min(viewport.height, Math.max(...boxes.map((box) => box[1] + box[3])) + 16);
  return [left, top, Math.max(0, right - left), Math.max(0, bottom - top)];
}

function asColor(value: string | Color): Color | null { return typeof value === "string" ? parseColor(value) : value; }
function blend(fg: Color, bg: Color): Color { return { r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 }; }
function luminance(color: Color): number {
  const channels = [color.r, color.g, color.b].map((value) => {
    const normalized = value / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
