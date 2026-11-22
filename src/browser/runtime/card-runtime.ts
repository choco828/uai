import type { UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";
import { applyAnimationRate, resumeAnimations, animationMax } from "./animation-control.js";
import { handleDebugMessage } from "./debug-bridge.js";
import { enterBucketMode, exitBucketMode, setBucketConfig, applyEdit as applyBucketEdit } from "./bucket.js";
import { enterMoveMode, exitMoveMode, applyEdit as applyMoveEdit } from "./move.js";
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
    if (data.type === "setMode") {
      exitBucketMode();
      exitMoveMode();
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
    if (data.type === "pause") { paused = true; applyAnimationRate(rate, paused); }
    if (data.type === "play") { paused = false; resumeAnimations(); }
    if (data.type === "step" && paused) {
      for (const animation of document.getAnimations()) {
        if (typeof animation.currentTime === "number") animation.currentTime += 1000 / 60;
      }
    }
    if (data.type === "seek" && paused) {
      for (const animation of startGroup.length ? startGroup : document.getAnimations()) {
        animation.currentTime = data.ms;
      }
    }
  });
  for (const type of ["animationstart", "transitionrun"]) {
    document.addEventListener(type, () => applyAnimationRate(rate, paused), true);
  }
  void animationMax;
}
