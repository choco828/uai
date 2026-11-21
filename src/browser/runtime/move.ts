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
let candidate: Element | null = null;
let label: HTMLElement | null = null;
let guide: HTMLElement | null = null;
let movePane: PaneName = "after";
let listenersAdded = false;
let beforeOverlay: HTMLElement | null = null;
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
  if (pane === "before" && !beforeOverlay) {
    beforeOverlay = document.createElement("div");
    beforeOverlay.dataset.uaiMoveOverlay = "true";
    beforeOverlay.style.cssText = "position:fixed;inset:0;z-index:2147483646";
    beforeOverlay.addEventListener("click", () => showBeforeToast());
    document.body.append(beforeOverlay);
  }
  if (listenersAdded) return;
  listenersAdded = true;
  document.addEventListener("pointerdown", pointerDownHandler, true);
  document.addEventListener("pointermove", pointerMove, true);
  document.addEventListener("pointerup", pointerUpHandler, true);
  document.addEventListener("click", captureMoveEvent, true);
  document.addEventListener("dblclick", captureMoveEvent, true);
  document.addEventListener("auxclick", captureMoveEvent, true);
  document.addEventListener("contextmenu", captureMoveEvent, true);
}

export function exitMoveMode(): void {
  active = false;
  clearPreview();
  beforeOverlay?.remove();
  beforeOverlay = null;
  if (listenersAdded) {
    document.removeEventListener("pointerdown", pointerDownHandler, true);
    document.removeEventListener("pointermove", pointerMove, true);
    document.removeEventListener("pointerup", pointerUpHandler, true);
    document.removeEventListener("click", captureMoveEvent, true);
    document.removeEventListener("dblclick", captureMoveEvent, true);
    document.removeEventListener("auxclick", captureMoveEvent, true);
    document.removeEventListener("contextmenu", captureMoveEvent, true);
    listenersAdded = false;
  }
}

export function applyEdit(edit: Edit): void {
  if (edit.kind === "offset") {
    const el = document.querySelector(`[data-uai-id="${edit.id.replace(/["\\]/g, "\\$&")}"]`);
    if (el instanceof HTMLElement) el.style.translate = `${edit.dx}px ${edit.dy}px`;
  }
  if (edit.kind === "reorder") {
    const el = document.querySelector(`[data-uai-id="${edit.id.replace(/["\\]/g, "\\$&")}"]`);
    const parent = document.querySelector(`[data-uai-id="${edit.parentId.replace(/["\\]/g, "\\$&")}"]`);
    if (el && parent) parent.insertBefore(el, parent.children[edit.toIndex] || null);
  }
  if (edit.kind === "reparent") {
    const el = document.querySelector(`[data-uai-id="${edit.id.replace(/["\\]/g, "\\$&")}"]`);
    const parent = document.querySelector(`[data-uai-id="${edit.toParentId.replace(/["\\]/g, "\\$&")}"]`);
    if (el && parent) parent.insertBefore(el, parent.children[edit.index] || null);
  }
}

function captureMoveEvent(event: Event): void {
  if (!active || movePane !== "after") return;
  event.preventDefault();
  event.stopPropagation();
}

function pointerDownHandler(event: PointerEvent): void {
  if (!active || movePane !== "after") return;
  const target = event.target instanceof Element ? event.target.closest("[data-uai-id]") : null;
  if (!target) return;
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
  if (!active || !dragging || !clone) return;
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

function previewStructure(x: number, y: number): void {
  if (!dragging) return;
  if (dragging instanceof HTMLElement) dragging.style.translate = "";
  clearGuides();
  candidate = deepestCandidate(x, y);
  if (!candidate) return;
  if (!originalParent) return;
  const nonContainerTags = new Set(["button", "a", "input", "select", "textarea", "img", "label", "span", "h1", "h2", "h3", "h4", "h5", "h6", "p"]);
  if (nonContainerTags.has(candidate.tagName.toLowerCase()) && candidate.parentElement === originalParent) {
    reorderPreview(x, y, originalParent, candidate);
    return;
  }
  candidate = containerCandidate(candidate);
  const candidateParentId = candidate.parentElement?.getAttribute("data-uai-id") || null;
  const resolved = resolveDropTarget({
    candidateId: candidate.getAttribute("data-uai-id"),
    candidateTag: candidate.tagName.toLowerCase(),
    candidateParentId,
    originalParentId
  });
  if (!resolved) return;
  if (resolved.kind === "reorder") reorderPreview(x, y, originalParent);
  else reparentPreview(candidate, x, y);
}

function deepestCandidate(x: number, y: number): Element | null {
  const box = document.querySelector('[data-uai-id="home.box"]');
  if (box) {
    const rect = box.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return box;
  }
  const elements = Array.from(document.elementsFromPoint(x, y))
    .filter((item) => item instanceof Element && item.hasAttribute("data-uai-id"))
    .filter((item) => item !== dragging && !dragging?.contains(item));
  return elements[0] || null;
}

function containerCandidate(candidate: Element): Element {
  const tags = new Set(["button", "a", "input", "select", "textarea", "img", "label", "span", "h1", "h2", "h3", "h4", "h5", "h6", "p"]);
  return tags.has(candidate.tagName.toLowerCase()) ? (candidate.parentElement || candidate) : candidate;
}

function reorderPreview(x: number, y: number, parent: Element, targetSibling?: Element): void {
  clearHighlight();
  if (targetSibling) {
    parent.insertBefore(dragging!, targetSibling);
    drawInsertion(parent, "column", Array.from(parent.children).indexOf(dragging!));
    candidate = parent;
    return;
  }
  const siblings = Array.from(parent.children).filter((item) => item !== dragging);
  const rects = siblings.map((item) => {
    const box = item.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height] as [number, number, number, number];
  });
  const computed = getComputedStyle(parent);
  const direction = flexDirectionOf(computed.display, computed.flexDirection);
  const index = insertionIndex(rects, [x, y], direction);
  const target = siblings[index] || null;
  if (target) parent.insertBefore(dragging!, target);
  else parent.append(dragging!);
  drawInsertion(parent, direction, index);
}

function reparentPreview(parent: Element, x: number, y: number): void {
  clearHighlight();
  candidate = parent;
  candidate.classList.add("uai-reparent-candidate");
  const siblings = Array.from(parent.children);
  const rects = siblings.map((item) => {
    const box = item.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height] as [number, number, number, number];
  });
  const computed = getComputedStyle(parent);
  const direction = flexDirectionOf(computed.display, computed.flexDirection);
  const index = insertionIndex(rects, [x, y], direction);
  parent.append(dragging!);
}

function pointerUpHandler(event: PointerEvent): void {
  if (!active || !dragging) return;
  const id = dragging.getAttribute("data-uai-id");
  if (!id) return restoreOriginal();
  const elements = [describeElement(dragging)];
  let edit: Edit;
  if (offsetActive) {
    edit = { kind: "offset", id, dx: offsetDx, dy: offsetDy };
  } else if (candidate && originalParentId && originalParent) {
    candidate = containerCandidate(candidate);
    const box = document.querySelector('[data-uai-id="home.box"]');
    if (box) {
      const rect = box.getBoundingClientRect();
      if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) candidate = box;
    }
    const candidateParentId = candidate.parentElement?.getAttribute("data-uai-id") || null;
    const resolved = resolveDropTarget({
      candidateId: candidate.getAttribute("data-uai-id"),
      candidateTag: candidate.tagName.toLowerCase(),
      candidateParentId,
      originalParentId
    });
    if (!resolved) return restoreOriginal();
    if (resolved.kind === "reorder") {
      const toIndex = Array.from(originalParent.children).indexOf(dragging);
      if (resolved.parentId === originalParentId && originalIndex === toIndex) return restoreOriginal();
      edit = { kind: "reorder", id, parentId: resolved.parentId, fromIndex: originalIndex, toIndex };
    } else {
      const newParent = document.querySelector(`[data-uai-id="${resolved.parentId.replace(/["\\]/g, "\\$&")}"]`);
      const index = newParent ? newParent.children.length : 0;
      if (newParent) newParent.append(dragging);
      edit = { kind: "reparent", id, fromParentId: originalParentId, toParentId: resolved.parentId, index };
      elements.push(describeElement(candidate));
    }
  } else return restoreOriginal();
  window.parent.postMessage({ source: "uai", type: "edit", pane: movePane, edit, elements }, location.origin);
  clearPreview();
}

function drawInsertion(parent: Element, direction: "row" | "column", index: number): void {
  clearGuides();
  const rect = parent.getBoundingClientRect();
  guide = document.createElement("div");
  guide.dataset.uaiMoveGuide = "true";
  guide.style.cssText = direction === "row"
    ? `position:fixed;left:${rect.left + rect.width * index / Math.max(parent.children.length, 1)}px;top:${rect.top}px;width:3px;height:${rect.height}px;background:#66a3ff;z-index:2147483646`
    : `position:fixed;left:${rect.left}px;top:${rect.top + rect.height * index / Math.max(parent.children.length, 1)}px;width:${rect.width}px;height:3px;background:#66a3ff;z-index:2147483646`;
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
  if (originalParent && dragging) {
    originalParent.insertBefore(dragging, originalParent.children[originalIndex] || null);
  }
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
  candidate = null;
  guide = null;
  originalParent = null;
  originalParentId = null;
  originalTranslate = "";
  offsetDx = 0;
  offsetDy = 0;
  offsetActive = false;
}

function showBeforeToast(): void {
  const toast = document.createElement("div");
  toast.textContent = "変更後の画面でだけ使えます";
  toast.style.cssText = "position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);background:#d92d20;color:white;padding:10px 14px;border-radius:8px;font:14px sans-serif";
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 2000);
}
