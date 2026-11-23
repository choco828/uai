import type { PaneName } from "../../shared/protocol.js";
import type { Edit } from "../../shared/edits.js";
import { snapToGrid } from "../../shared/edits.js";
import { findGuides, flexDirectionOf, insertionIndex, resolveDropTarget } from "../../shared/move-geometry.js";
import { describeElement } from "./describe-dom.js";

let active = false;
let dragging: Element | null = null;
let clone: HTMLElement | null = null;
let startX = 0;
let startY = 0;
let label: HTMLElement | null = null;
let guide: HTMLElement | null = null;
let movePane: PaneName = "after";
let listenersAdded = false;
let beforeStart: { x: number; y: number } | null = null;
let beforeNotified = false;
let moved = false;
let originalIndex = 0;
let originalParent: Element | null = null;
let originalParentId: string | null = null;
let originalTranslate = "";
let offsetDx = 0;
let offsetDy = 0;
let offsetActive = false;

export function isMoveMode(): boolean { return active; }

export function enterMoveMode(pane: PaneName): void {
  active = true;
  movePane = pane;
  if (listenersAdded) return;
  listenersAdded = true;
  document.addEventListener("pointerdown", pointerDownHandler, true);
  document.addEventListener("pointermove", pointerMove, true);
  document.addEventListener("pointerup", pointerUpHandler, true);
  document.addEventListener("click", captureMoveEvent, true);
  document.addEventListener("dblclick", captureMoveEvent, true);
  document.addEventListener("auxclick", captureMoveEvent, true);
}

export function exitMoveMode(): void {
  active = false;
  clearPreview();
  beforeStart = null;
  beforeNotified = false;
  if (listenersAdded) {
    document.removeEventListener("pointerdown", pointerDownHandler, true);
    document.removeEventListener("pointermove", pointerMove, true);
    document.removeEventListener("pointerup", pointerUpHandler, true);
    document.removeEventListener("click", captureMoveEvent, true);
    document.removeEventListener("dblclick", captureMoveEvent, true);
    document.removeEventListener("auxclick", captureMoveEvent, true);
    listenersAdded = false;
  }
}

export function applyEdit(edit: Edit): void {
  if (edit.kind === "offset") {
    const el = document.querySelector(`[data-uai-id="${edit.id.replace(/["\\]/g, "\\$&")}"]`);
    if (el instanceof HTMLElement) el.style.translate = `${edit.dx}px ${edit.dy}px`;
  }
  // toIndex / index は「動かす要素を除いた兄弟」の中での位置
  if (edit.kind === "reorder") {
    const el = document.querySelector(`[data-uai-id="${cssEscape(edit.id)}"]`);
    const parent = edit.parentId ? document.querySelector(`[data-uai-id="${cssEscape(edit.parentId)}"]`) : el?.parentElement;
    if (el && parent) insertAt(parent, el, edit.toIndex);
  }
  if (edit.kind === "reparent") {
    const el = document.querySelector(`[data-uai-id="${cssEscape(edit.id)}"]`);
    const parent = document.querySelector(`[data-uai-id="${cssEscape(edit.toParentId)}"]`);
    if (el && parent) insertAt(parent, el, edit.index);
  }
}

function insertAt(parent: Element, el: Element, index: number): void {
  const siblings = Array.from(parent.children).filter((item) => item !== el);
  parent.insertBefore(el, siblings[index] || null);
}

function captureMoveEvent(event: Event): void {
  if (!active || event.type === "contextmenu") return;
  event.preventDefault();
  event.stopPropagation();
}

function pointerDownHandler(event: PointerEvent): void {
  if (!active || event.button !== 0) return;
  const target = event.target instanceof Element ? event.target.closest("[data-uai-id]") : null;
  if (!target) return;
  if (movePane === "before") {
    beforeStart = { x: event.clientX, y: event.clientY };
    beforeNotified = false;
    event.preventDefault();
    return;
  }
  moved = false;
  dragging = target;
  originalIndex = Array.from(target.parentElement?.children || []).indexOf(target);
  originalParent = target.parentElement;
  originalParentId = originalParent?.getAttribute("data-uai-id") || null;
  originalTranslate = target instanceof HTMLElement ? target.style.translate : "";
  startX = event.clientX;
  startY = event.clientY;
  const rect = target.getBoundingClientRect();
  clone = document.createElement("div");
  clone.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;opacity:.45;pointer-events:none;z-index:2147483645;background:${getComputedStyle(target).backgroundColor}`;
  clone.textContent = target.textContent?.slice(0, 30) || "";
  document.body.append(clone);
  label = document.createElement("div");
  label.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;background:#202737;color:white;padding:4px 6px;border-radius:4px;font:12px sans-serif";
  document.body.append(label);
  event.preventDefault();
}

function pointerMove(event: PointerEvent): void {
  if (active && movePane === "before" && beforeStart) {
    if (!beforeNotified && Math.hypot(event.clientX - beforeStart.x, event.clientY - beforeStart.y) >= 3) {
      beforeNotified = true;
      event.preventDefault();
      event.stopPropagation();
      showBeforeToast();
    }
    return;
  }
  if (!active || !dragging || !clone) return;
  if (!moved && Math.hypot(event.clientX - startX, event.clientY - startY) < 3) return;
  moved = true;
  offsetActive = event.altKey;
  const dx = snapToGrid(event.clientX - startX);
  const dy = snapToGrid(event.clientY - startY);
  clone.style.left = `${event.clientX - clone.offsetWidth / 2}px`;
  clone.style.top = `${event.clientY - clone.offsetHeight / 2}px`;
  if (event.altKey) previewOffset(dx, dy);
  else previewStructure(event.clientX, event.clientY);
  if (label) {
    label.textContent = `${dx}px, ${dy}px`;
    label.style.left = `${event.clientX + 12}px`;
    label.style.top = `${event.clientY + 12}px`;
  }
}

function previewOffset(dx: number, dy: number): void {
  if (!(dragging instanceof HTMLElement)) return;
  clearStructure();
  plan = null;
  putBackToOriginal();
  const rect = dragging.getBoundingClientRect();
  const parent = dragging.parentElement?.getBoundingClientRect();
  if (!parent) return;
  const siblings = Array.from(dragging.parentElement?.children || []).filter((item) => item !== dragging);
  const rects = siblings.map((item) => {
    const box = item.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height] as [number, number, number, number];
  });
  const original = [rect.left + dx, rect.top + dy, rect.width, rect.height] as [number, number, number, number];
  const guides = findGuides(original, [parent.left, parent.top, parent.width, parent.height], rects);
  offsetDx = snapToGrid(dx + guides.dx);
  offsetDy = snapToGrid(dy + guides.dy);
  dragging.style.translate = `${offsetDx}px ${offsetDy}px`;
  drawGuides(guides.vertical, guides.horizontal);
  if (label) label.textContent = `右に ${offsetDx}px、下に ${offsetDy}px`;
}

interface DropPlan {
  kind: "reorder" | "reparent";
  parent: Element;
  parentId: string;
  index: number;
}

let plan: DropPlan | null = null;

function previewStructure(x: number, y: number): void {
  if (!dragging) return;
  if (dragging instanceof HTMLElement) dragging.style.translate = originalTranslate;
  clearGuides();
  clearHighlight();
  // ドラッグ中は DOM を動かさない(動かすとレイアウトがずれ、ポインターの下の要素が変わって暴れる)。
  // 挿入位置の線と付け替え先の強調だけを出し、DOM は指を離したときに動かす。
  plan = planDrop(x, y);
  if (!plan) return;
  if (plan.kind === "reparent") plan.parent.classList.add("uai-reparent-candidate");
  drawInsertion(plan.parent, directionOf(plan.parent), plan.index);
}

function siblingsOf(parent: Element): Element[] {
  return Array.from(parent.children).filter((item) => item !== dragging);
}

/** 非表示(大きさ 0)の兄弟を除いて挿入位置を求め、DOM 上の位置(dragging を除いた兄弟の番号)に戻す */
function domInsertionIndex(parent: Element, x: number, y: number): number {
  const siblings = siblingsOf(parent);
  const visible = siblings
    .map((item, index) => ({ index, box: item.getBoundingClientRect() }))
    .filter((item) => item.box.width > 0 && item.box.height > 0);
  const rects = visible.map(({ box }) => [box.left, box.top, box.width, box.height] as [number, number, number, number]);
  const position = insertionIndex(rects, [x, y], directionOf(parent));
  return position < visible.length ? visible[position].index : siblings.length;
}

/** ポインターの下から、並べ替えか付け替えかと、その挿入位置を決める */
function planDrop(x: number, y: number): DropPlan | null {
  if (!dragging || !originalParent) return null;
  const candidate = deepestCandidate(x, y);
  if (!candidate) return null;
  const target = resolveTargetParent(candidate, x, y);
  if (!target) return null;
  const { kind, parent, parentId } = target;
  return { kind, parent, parentId, index: domInsertionIndex(parent, x, y) };
}

/**
 * 兄弟や元の親の上なら並べ替え(元の親に ID が無くてもよい)。
 * それ以外は resolveDropTarget の規則で付け替え先を決める(付け替え先には ID が必要)。
 */
function resolveTargetParent(candidate: Element, x: number, y: number): { kind: "reorder" | "reparent"; parent: Element; parentId: string } | null {
  if (!dragging || !originalParent) return null;
  const candidateId = candidate.getAttribute("data-uai-id");
  if (candidate.parentElement === originalParent && candidateId && isContainer(candidate) && isInCenter(candidate, x, y)) {
    return { kind: "reparent", parent: candidate, parentId: candidateId };
  }
  if (candidate === originalParent || candidate.parentElement === originalParent) {
    return { kind: "reorder", parent: originalParent, parentId: originalParentId || "" };
  }
  const resolved = resolveDropTarget({
    candidateId: candidate.getAttribute("data-uai-id"),
    candidateTag: candidate.tagName.toLowerCase(),
    candidateParentId: candidate.parentElement?.getAttribute("data-uai-id") || null,
    originalParentId: originalParentId || "\u0000"
  });
  if (!resolved || resolved.kind !== "reparent") return null;
  const parent = document.querySelector(`[data-uai-id="${cssEscape(resolved.parentId)}"]`);
  if (!parent || parent === dragging || dragging.contains(parent) || parent === originalParent) return null;
  return { kind: "reparent", parent, parentId: resolved.parentId };
}

const NON_CONTAINER_TAGS = new Set(["button", "a", "input", "select", "textarea", "img", "label", "span", "h1", "h2", "h3", "h4", "h5", "h6", "p"]);

function isContainer(element: Element): boolean {
  return !NON_CONTAINER_TAGS.has(element.tagName.toLowerCase());
}

/** 兄弟の箱の中央 50% に落としたときだけ、その中への付け替えとみなす(端なら並べ替え) */
function isInCenter(element: Element, x: number, y: number): boolean {
  const rect = element.getBoundingClientRect();
  const horizontal = originalParent ? directionOf(originalParent) === "row" : false;
  const position = horizontal ? (x - rect.left) / rect.width : (y - rect.top) / rect.height;
  return position >= 0.25 && position <= 0.75;
}

function directionOf(parent: Element): "row" | "column" {
  const computed = getComputedStyle(parent);
  return flexDirectionOf(computed.display, computed.flexDirection);
}

function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

function deepestCandidate(x: number, y: number): Element | null {
  const elements = Array.from(document.elementsFromPoint(x, y))
    .filter((item) => item.hasAttribute("data-uai-id"))
    .filter((item) => item !== dragging && !dragging?.contains(item));
  return elements[0] || null;
}

function putBackToOriginal(): void {
  if (originalParent && dragging) {
    const siblings = Array.from(originalParent.children).filter((item) => item !== dragging);
    originalParent.insertBefore(dragging, siblings[originalIndex] || null);
  }
}

function buildStructureEdit(id: string): Edit | null {
  if (!plan) return null;
  if (plan.kind === "reorder") {
    if (plan.index === originalIndex) return null;
    return { kind: "reorder", id, parentId: plan.parentId, fromIndex: originalIndex, toIndex: plan.index };
  }
  return { kind: "reparent", id, fromParentId: originalParentId || "", toParentId: plan.parentId, index: plan.index };
}

function pointerUpHandler(): void {
  if (movePane === "before") { beforeStart = null; beforeNotified = false; return; }
  if (!active || !dragging) return;
  if (!moved) return restoreOriginal();
  const id = dragging.getAttribute("data-uai-id");
  const edit: Edit | null = !id ? null
    : offsetActive ? { kind: "offset", id, dx: offsetDx, dy: offsetDy }
    : buildStructureEdit(id);
  if (!edit) return restoreOriginal();
  if (edit.kind !== "offset" && plan) plan.parent.insertBefore(dragging, siblingsOf(plan.parent)[plan.index] || null);
  const elements = [describeElement(dragging)];
  if (edit.kind === "reparent" && plan) elements.push(describeElement(plan.parent));
  window.parent.postMessage({ source: "uai", type: "edit", pane: movePane, edit, elements }, location.origin);
  clearPreview();
}

function drawInsertion(parent: Element, direction: "row" | "column", index: number): void {
  clearGuides();
  const rect = parent.getBoundingClientRect();
  const siblings = siblingsOf(parent);
  const next = siblings[index]?.getBoundingClientRect();
  const last = siblings[siblings.length - 1]?.getBoundingClientRect();
  // 挿入位置の直後の兄弟の手前の辺に線を引く。末尾なら最後の兄弟の後ろの辺
  const edgeX = next ? next.left : last ? last.right : rect.left;
  const edgeY = next ? next.top : last ? last.bottom : rect.top;
  guide = document.createElement("div");
  guide.dataset.uaiMoveGuide = "true";
  guide.style.cssText = direction === "row"
    ? `position:fixed;left:${edgeX - 1}px;top:${rect.top}px;width:3px;height:${rect.height}px;background:#66a3ff;z-index:2147483646;pointer-events:none`
    : `position:fixed;left:${rect.left}px;top:${edgeY - 1}px;width:${rect.width}px;height:3px;background:#66a3ff;z-index:2147483646;pointer-events:none`;
  document.body.append(guide);
}

function drawGuides(vertical: number[], horizontal: number[]): void {
  clearGuides();
  for (const x of vertical) {
    const line = document.createElement("div");
    line.style.cssText = `position:fixed;left:${x}px;top:0;width:2px;height:100vh;background:#ffb020;z-index:2147483646`;
    document.body.append(line);
  }
  for (const y of horizontal) {
    const line = document.createElement("div");
    line.style.cssText = `position:fixed;left:0;top:${y}px;width:100vw;height:2px;background:#ffb020;z-index:2147483646`;
    document.body.append(line);
  }
}

function clearStructure(): void { clearGuides(); clearHighlight(); }
function clearGuides(): void { document.querySelectorAll("[data-uai-move-guide]").forEach((item) => item.remove()); }
function clearHighlight(): void { document.querySelectorAll(".uai-reparent-candidate").forEach((item) => item.classList.remove("uai-reparent-candidate")); }
function restoreOriginal(): void {
  if (dragging instanceof HTMLElement) dragging.style.translate = originalTranslate;
  putBackToOriginal();
  clearPreview();
}
function clearPreview(): void {
  clone?.remove();
  clone = null;
  label?.remove();
  label = null;
  clearGuides();
  clearHighlight();
  dragging = null;
  guide = null;
  originalParent = null;
  originalParentId = null;
  originalTranslate = "";
  offsetDx = 0;
  offsetDy = 0;
  offsetActive = false;
  moved = false;
  plan = null;
}

function showBeforeToast(): void {
  const toast = document.createElement("div");
  toast.textContent = "変更後の画面でだけ使えます";
  toast.style.cssText = "position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);background:#d92d20;color:white;padding:10px 14px;border-radius:8px;font:14px sans-serif";
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 2000);
}
