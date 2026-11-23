import type { UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";
import { applyAnimationRate, resumeAnimations, animationMax } from "./animation-control.js";
import { handleDebugMessage } from "./debug-bridge.js";
import { enterBucketMode, exitBucketMode, setBucketConfig, applyEdit as applyBucketEdit } from "./bucket.js";
import { enterMoveMode, exitMoveMode, applyEdit as applyMoveEdit } from "./move.js";
import { enterSelectMode, exitSelectMode, isSelecting, selectRect, highlight, clearHighlight } from "./selection.js";
import type { Edit } from "../../shared/edits.js";

const script = Array.from(document.scripts).find((item) => item.dataset.uaiCard);
const card = script?.dataset.uaiCard;
let rate = 1;
let paused = false;
let startGroup: Animation[] = [];

function send(message: UaiMessage): void {
  window.parent.postMessage(message, location.origin);
}

if (card) {
  send({ source: "uai", type: "cardReady", card });
  const reportSize = (): void => {
    const root = document.querySelector<HTMLElement>("#uai-card-root");
    if (!root) return;
    send({ source: "uai", type: "cardSize", card, width: root.scrollWidth, height: root.scrollHeight });
  };
  reportSize();
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(reportSize);
    const root = document.querySelector<HTMLElement>("#uai-card-root");
    if (root) observer.observe(root);
  }
  window.addEventListener("message", (message: MessageEvent) => {
    if (!isUaiMessage(message.data)) return;
    const data = message.data;
    if (data.type === "debugInvoke") handleDebugMessage(data);
    if (data.type === "selectRect") selectRect("after", data.rect, card);
    if (data.type === "highlight") highlight(data.ids);
    if (data.type === "clearHighlight") clearHighlight();
    if (data.type === "setMode") {
      exitSelectMode();
      exitBucketMode();
      exitMoveMode();
      if (data.mode === "select") enterSelectMode("after", () => card);
      if (data.mode === "bucket") enterBucketMode("after");
      if (data.mode === "move") enterMoveMode("after");
    }
    if (data.type === "bucketConfig") setBucketConfig({ color: data.color, property: data.property, scope: data.scope, eyedropper: data.eyedropper });
    if (data.type === "applyEdits") {
      for (const edit of data.edits as Edit[]) {
        applyBucketEdit(edit);
        applyMoveEdit(edit);
      }
    }
    if (data.type === "setRate") { rate = data.rate; applyAnimationRate(rate, paused); }
    if (data.type === "pause") { paused = true; applyAnimationRate(rate, paused); reportAnimations(); }
    if (data.type === "play") { paused = false; resumeAnimations(); }
    if (data.type === "step" && paused) {
      for (const animation of document.getAnimations()) {
        if (typeof animation.currentTime === "number") animation.currentTime += 1000 / 60;
      }
    }
    if (data.type === "seek" && paused) {
      const group = startGroup.length ? startGroup : document.getAnimations();
      for (const animation of group) {
        animation.currentTime = data.ms;
      }
      reportAnimations(group);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isSelecting()) return;
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
      || (target instanceof HTMLElement && target.isContentEditable);
    const undoKey = (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase());
    if (undoKey && typing) return;
    if (!undoKey && event.key !== "Escape") return;
    // Esc はページ側の処理(ダイアログを閉じるなど)も生かすため、止めずに中継だけする
    if (undoKey) { event.preventDefault(); event.stopPropagation(); }
    send({ source: "uai", type: "key", pane: "after", card, key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey });
  }, true);
  let lastStart = 0;
  for (const type of ["animationstart", "transitionrun"]) {
    document.addEventListener(type, () => {
      const now = performance.now();
      const active = document.getAnimations();
      if (now - lastStart > 300) startGroup = active;
      else startGroup = [...startGroup, ...active.filter((item) => !startGroup.includes(item))];
      lastStart = now;
      applyAnimationRate(rate, paused);
      if (paused) reportAnimations();
    }, true);
  }
}

function reportAnimations(group = startGroup.length ? startGroup : document.getAnimations()): void {
  if (!card) return;
  send({ source: "uai", type: "animations", pane: "after", card, maxMs: animationMax(group) });
}
