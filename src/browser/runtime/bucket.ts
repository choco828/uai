import type { PaneName } from "../../shared/protocol.js";
import type { Edit, ColorProperty } from "../../shared/edits.js";
import { collectTokens, describeElement } from "./describe-dom.js";
import { tokenize } from "../../shared/describe.js";

export type BucketConfig = { color: string; property: ColorProperty; scope: "element" | "token"; eyedropper: boolean };
let active = false;
let config: BucketConfig = { color: "#ff0000", property: "background-color", scope: "element", eyedropper: false };
let overlay: HTMLElement | null = null;

export function isBucketMode(): boolean { return active; }

export function setBucketConfig(next: BucketConfig): void { config = next; }

export function enterBucketMode(pane: PaneName): void {
  active = true;
  if (overlay) return;
  overlay = document.createElement("div");
  overlay.dataset.uaiBucketOverlay = "true";
  overlay.style.cssText = "position:fixed;inset:0;z-index:2147483646";
  if (pane === "before") overlay.style.pointerEvents = "auto";
  document.body.append(overlay);
  overlay.addEventListener("click", (event) => handleClick(pane, event));
}

export function exitBucketMode(): void {
  active = false;
  overlay?.remove();
  overlay = null;
}

function handleClick(pane: PaneName, event: MouseEvent): void {
  if (pane === "before") {
    showToast("変更後の画面でだけ使えます");
    return;
  }
  if (overlay) overlay.style.pointerEvents = "none";
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-uai-id]");
  if (overlay) overlay.style.pointerEvents = "auto";
  if (config.eyedropper) {
    if (target) {
      const color = getComputedStyle(target).getPropertyValue(config.property).trim();
      window.parent.postMessage({ source: "uai", type: "eyedrop", pane, color: normalizeHex(color) }, location.origin);
    }
    return;
  }
  const el = target;
  if (!(el instanceof Element)) return;
  const id = el.getAttribute("data-uai-id");
  if (!id) return;
  const scope = event.shiftKey ? (config.scope === "element" ? "token" : "element") : config.scope;
  if (scope === "element") applyElement(pane, el, id);
  else applyToken(pane, el, id);
}

function applyElement(pane: PaneName, el: Element, id: string): void {
  const computed = getComputedStyle(el).getPropertyValue(config.property).trim();
  if (el instanceof HTMLElement) el.style.setProperty(config.property, config.color, "important");
  const edit: Edit = { kind: "bucket", scope: "element", id, property: config.property, from: computed, to: config.color };
  sendEdit(pane, edit, el);
}

function applyToken(pane: PaneName, el: Element, id: string): void {
  const computed = getComputedStyle(el).getPropertyValue(config.property).trim();
  const tokenized = tokenize({ [config.property]: computed }, collectTokens())[config.property];
  if (!tokenized.startsWith("var(")) {
    showToast("この色はトークンに紐づいていません。要素だけを塗ります");
    applyElement(pane, el, id);
    return;
  }
  const token = tokenized.slice(4, -1);
  document.documentElement.style.setProperty(token, config.color);
  const edit: Edit = { kind: "bucket", scope: "token", token, property: config.property, from: computed, to: config.color, id };
  sendEdit(pane, edit, el);
}

function sendEdit(pane: PaneName, edit: Edit, el: Element): void {
  window.parent.postMessage({ source: "uai", type: "edit", pane, edit, elements: [describeElement(el)] }, location.origin);
}

export function applyEdit(edit: Edit): void {
  if (edit.kind !== "bucket") return;
  if (edit.scope === "element") {
    const el = document.querySelector(`[data-uai-id="${edit.id.replace(/["\\]/g, "\\$&")}"]`);
    if (el instanceof HTMLElement) el.style.setProperty(edit.property, edit.to, "important");
  } else {
    document.documentElement.style.setProperty(edit.token, edit.to);
  }
}

export function reportTokens(pane: PaneName): void {
  const tokens = Object.entries(collectTokens())
    .filter(([, value]) => /^rgb(a)?\(|^#[0-9a-f]/i.test(value))
    .map(([name, value]) => ({ name, value }));
  window.parent.postMessage({ source: "uai", type: "tokens", pane, tokens }, location.origin);
}

function normalizeHex(value: string): string {
  const match = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return value.startsWith("#") ? value : "#000000";
  return `#${match.slice(1).map((item) => Number(item).toString(16).padStart(2, "0")).join("")}`;
}

function showToast(message: string): void {
  const toast = document.createElement("div");
  toast.textContent = message;
  toast.style.cssText = "position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);background:#d92d20;color:white;padding:10px 14px;border-radius:8px;font:14px sans-serif";
  document.body.append(toast);
  window.setTimeout(() => toast.remove(), 2000);
}
