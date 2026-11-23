import type { PaneName } from "../../shared/protocol.js";
import type { ElementInfo } from "../../shared/describe.js";
import { isClick, normalizeRect, pickElements } from "../../shared/describe.js";
import { collectCandidates, describeElement } from "./describe-dom.js";

let selecting = false;
let overlay: HTMLElement | null = null;
let rectangle: HTMLElement | null = null;
let escapeHandler: ((event: KeyboardEvent) => void) | null = null;

export function isSelecting(): boolean {
  return selecting;
}

export function enterSelectMode(pane: PaneName, getPath: () => string = () => getPanePath(pane)): void {
  if (overlay) return;
  selecting = true;
  overlay = document.createElement("div");
  overlay.dataset.uaiSelectOverlay = "true";
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483646;cursor:crosshair";
  document.body.append(overlay);
  let start: [number, number] | null = null;
  overlay.addEventListener("pointerdown", (event) => {
    start = [event.clientX, event.clientY];
    overlay!.setPointerCapture(event.pointerId);
    rectangle = document.createElement("div");
    rectangle.style.cssText = "position:fixed;border:2px solid #66a3ff;background:rgba(102,163,255,.18);pointer-events:none";
    document.body.append(rectangle);
  });
  overlay.addEventListener("pointermove", (event) => {
    if (!start || !rectangle) return;
    const rect = normalizeRect(start[0], start[1], event.clientX, event.clientY);
    rectangle.style.left = `${rect[0]}px`;
    rectangle.style.top = `${rect[1]}px`;
    rectangle.style.width = `${rect[2]}px`;
    rectangle.style.height = `${rect[3]}px`;
  });
  overlay.addEventListener("pointerup", (event) => {
    if (!start) return;
    const rect = normalizeRect(start[0], start[1], event.clientX, event.clientY);
    rectangle?.remove();
    rectangle = null;
    completeSelection(pane, rect, [event.clientX, event.clientY], overlay!, getPath);
    start = null;
  });
  escapeHandler = escapeListener(pane);
  document.addEventListener("keydown", escapeHandler, true);
}

export function selectRect(pane: PaneName, rect: [number, number, number, number], path?: string): void {
  completeSelection(pane, rect, [rect[0], rect[1]], undefined, () => path ?? getPanePath(pane));
}

function completeSelection(pane: PaneName, rect: [number, number, number, number], point: [number, number], layer?: HTMLElement, getPath: () => string = () => getPanePath(pane)): void {
  let elements: ElementInfo[];
  if (isClick(rect)) {
    if (layer) layer.style.pointerEvents = "none";
    const target = document.elementFromPoint(point[0], point[1])?.closest("[data-uai-id]");
    if (layer) layer.style.pointerEvents = "auto";
    elements = target ? [describeElement(target)] : [];
  } else elements = pickElements(collectCandidates(), rect);
  if (elements[0]?.id) highlight(elements.map((item) => item.id!).filter(Boolean));
  window.parent.postMessage({ source: "uai", type: "selection", pane, path: getPath(), rect, elements }, location.origin);
}

function escapeListener(pane: PaneName): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.key !== "Escape") return;
    window.parent.postMessage({ source: "uai", type: "selectCancel", pane }, location.origin);
    exitSelectMode();
  };
}

export function exitSelectMode(): void {
  selecting = false;
  if (escapeHandler) document.removeEventListener("keydown", escapeHandler, true);
  escapeHandler = null;
  overlay?.remove();
  overlay = null;
  rectangle?.remove();
  rectangle = null;
  clearHighlight();
}

export function highlight(ids: string[]): void {
  clearHighlight();
  for (const id of ids) {
    const element = document.querySelector(`[data-uai-id="${id.replace(/["\\]/g, "\\$&")}"]`);
    if (!element) continue;
    const rect = element.getBoundingClientRect();
    const box = document.createElement("div");
    box.dataset.uaiHighlight = "true";
    box.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;outline:2px solid #ffb020;pointer-events:none;z-index:2147483645`;
    document.body.append(box);
  }
}

export function clearHighlight(): void {
  document.querySelectorAll("[data-uai-highlight]").forEach((item) => item.remove());
}

function getPanePath(pane: PaneName): string {
  const marker = pane === "before" ? "/pane/before/" : "/pane/after/";
  const index = location.pathname.indexOf(marker);
  return index >= 0 ? location.pathname.slice(index + marker.length) : location.pathname;
}
