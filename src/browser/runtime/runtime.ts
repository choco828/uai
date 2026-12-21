import type { PaneName, SyncEvent, UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";
import { toScrollRatio, fromScrollRatio, isScrollEcho } from "../../shared/sync.js";
import type { ScrollPosition } from "../../shared/sync.js";
import { enterSelectMode, exitSelectMode, isSelecting, highlight, clearHighlight, selectRect } from "./selection.js";
import { enterBucketMode, exitBucketMode, isBucketMode, setBucketConfig, reportTokens, applyEdit as applyBucketEdit } from "./bucket.js";
import { enterMoveMode, exitMoveMode, isMoveMode, applyEdit as applyMoveEdit } from "./move.js";
import type { Edit } from "../../shared/edits.js";
import { installViewInput } from "./view-input.js";
import { handleDebugMessage, installDebugBridge } from "./debug-bridge.js";
import { applyAnimationRate, resumeAnimations, animationMax } from "./animation-control.js";

const paneElement = Array.from(document.scripts).find((script) => script.dataset.uaiPane) as HTMLScriptElement | undefined;
const pane = paneElement?.dataset.uaiPane as PaneName | undefined;
if (pane) {
  const currentPane: PaneName = pane;
  let replaying = false;
  let rate = 1;
  let paused = false;
  let lastStart = 0;
  let startGroup: Animation[] = [];
  const triedParts = new Map<string, { element: Element; style: HTMLStyleElement | null; script: HTMLScriptElement | null; disabled: HTMLLinkElement[] }>();

  function send(message: UaiMessage): void {
    window.parent.postMessage(message, location.origin);
  }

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
    send({ source: "uai", type: "key", pane: currentPane, key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey });
  }, true);

  function reportReady(): void {
    installDebugBridge(currentPane, send);
    send({ source: "uai", type: "ready", pane: currentPane, path: getPanePath() });
    if (currentPane === "after") reportTokens(currentPane);
  }

  function getPanePath(): string {
    const marker = currentPane === "before" ? "/pane/before/" : "/pane/after/";
    const index = location.pathname.indexOf(marker);
    return index >= 0 ? location.pathname.slice(index + marker.length) : location.pathname;
  }

  function emit(event: SyncEvent): void {
    if (!replaying && !isSelecting() && !isBucketMode() && !isMoveMode()) send({ source: "uai", type: "event", pane: currentPane, event });
  }

  function coordinateFor(target: Element): { rx: number; ry: number } | undefined {
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    return {
      rx: (rect.left + rect.width / 2) / window.innerWidth,
      ry: (rect.top + rect.height / 2) / window.innerHeight
    };
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const closest = target?.closest("[data-uai-id]");
    const element = closest || target;
    if (!element) return;
    const id = closest?.getAttribute("data-uai-id") || undefined;
    emit({ kind: "click", id, coordinate: id ? undefined : coordinateFor(element), timestamp: Date.now() });
  }, true);

  document.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) return;
    const target = event.target;
    const id = target.closest("[data-uai-id]")?.getAttribute("data-uai-id") || undefined;
    emit({ kind: "input", id, coordinate: id ? undefined : coordinateFor(target), value: target.value, timestamp: Date.now() });
  }, true);

  document.addEventListener("change", (event) => {
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) return;
    const target = event.target;
    const id = target.closest("[data-uai-id]")?.getAttribute("data-uai-id") || undefined;
    const checked = target instanceof HTMLInputElement ? target.checked : undefined;
    emit({ kind: "change", id, coordinate: id ? undefined : coordinateFor(target), value: target instanceof HTMLSelectElement ? target.value : undefined, checked, timestamp: Date.now() });
  }, true);

  document.addEventListener("keydown", (event) => {
    if (!["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const target = event.target instanceof Element ? event.target : document.documentElement;
    const id = target.closest("[data-uai-id]")?.getAttribute("data-uai-id") || undefined;
    emit({ kind: "keydown", id, coordinate: id ? undefined : coordinateFor(target), key: event.key, timestamp: Date.now() });
  }, true);

  let scrollQueued = false;
  // 相手の窓から受けて動かした位置。この位置のままの scroll イベントは送り返さない
  const appliedScroll = new WeakMap<object, ScrollPosition>();
  function isEcho(key: object, current: ScrollPosition): boolean {
    if (isScrollEcho(appliedScroll.get(key), current)) return true;
    appliedScroll.delete(key);
    return false;
  }
  function recordScroll(): void {
    scrollQueued = false;
    const target = document.documentElement;
    emit({
      kind: "scroll",
      coordinate: {
        rx: toScrollRatio(window.scrollX, target.scrollWidth, window.innerWidth),
        ry: toScrollRatio(window.scrollY, target.scrollHeight, window.innerHeight)
      },
      scrollLeftRatio: toScrollRatio(window.scrollX, target.scrollWidth, window.innerWidth),
      scrollTopRatio: toScrollRatio(window.scrollY, target.scrollHeight, window.innerHeight),
      timestamp: Date.now()
    });
  }
  document.addEventListener("scroll", (event) => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      const target = event.target instanceof Element ? event.target : null;
      const closest = target?.closest("[data-uai-id]");
      if (closest) {
        if (isEcho(closest, { left: closest.scrollLeft, top: closest.scrollTop })) return;
        const id = closest.getAttribute("data-uai-id") || undefined;
        emit({
          kind: "scroll",
          id,
          scrollLeftRatio: toScrollRatio(closest.scrollLeft, closest.scrollWidth, closest.clientWidth),
          scrollTopRatio: toScrollRatio(closest.scrollTop, closest.scrollHeight, closest.clientHeight),
          timestamp: Date.now()
        });
      } else {
        if (isEcho(document, { left: window.scrollX, top: window.scrollY })) return;
        recordScroll();
      }
    });
  }, true);

  function applyToNew(): void {
    applyAnimationRate(rate, paused);
  }
  function resumeAll(): void {
    resumeAnimations();
  }
  function reportAnimations(): void {
    send({ source: "uai", type: "animations", pane: currentPane, maxMs: animationMax(startGroup.length ? startGroup : document.getAnimations()) });
  }

  document.addEventListener("animationstart", () => {
    const now = performance.now();
    const newlyStarted = document.getAnimations();
    if (now - lastStart > 300) startGroup = newlyStarted;
    else startGroup = [...startGroup, ...newlyStarted.filter((item) => !startGroup.includes(item))];
    lastStart = now;
    applyToNew();
    if (paused) reportAnimations();
  }, true);
  document.addEventListener("transitionrun", () => {
    const now = performance.now();
    const newlyStarted = document.getAnimations();
    if (now - lastStart > 300) startGroup = newlyStarted;
    else startGroup = [...startGroup, ...newlyStarted.filter((item) => !startGroup.includes(item))];
    lastStart = now;
    applyToNew();
    if (paused) reportAnimations();
  }, true);

  function replay(event: SyncEvent): void {
    replaying = true;
    let target: Element | null = null;
    if (event.id) target = document.querySelector(`[data-uai-id="${event.id.replace(/["\\]/g, "\\$&")}"]`);
    if (!target && event.coordinate) {
      const x = event.coordinate.rx * window.innerWidth;
      const y = event.coordinate.ry * window.innerHeight;
      target = document.elementFromPoint(x, y);
    }
    if (!target) {
      send({ source: "uai", type: "notFound", pane: currentPane });
      replaying = false;
      return;
    }
    if (event.kind === "click" && target instanceof HTMLElement) target.click();
    if (event.kind === "input") {
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
        target.value = event.value || "";
        target.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    if (event.kind === "change") {
      if (target instanceof HTMLInputElement) {
        target.checked = Boolean(event.checked);
        target.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (target instanceof HTMLSelectElement) {
        target.value = event.value || "";
        target.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (event.kind === "scroll") {
      if (event.id) {
        const scrollTarget = document.querySelector(`[data-uai-id="${event.id.replace(/["\\]/g, "\\$&")}"]`);
        if (scrollTarget instanceof HTMLElement) {
          scrollTarget.scrollLeft = fromScrollRatio(event.scrollLeftRatio || 0, scrollTarget.scrollWidth, scrollTarget.clientWidth);
          scrollTarget.scrollTop = fromScrollRatio(event.scrollTopRatio || 0, scrollTarget.scrollHeight, scrollTarget.clientHeight);
          appliedScroll.set(scrollTarget, { left: scrollTarget.scrollLeft, top: scrollTarget.scrollTop });
        }
      } else {
        window.scrollTo(
          fromScrollRatio(event.scrollLeftRatio || 0, document.documentElement.scrollWidth, window.innerWidth),
          fromScrollRatio(event.scrollTopRatio || 0, document.documentElement.scrollHeight, window.innerHeight)
        );
        appliedScroll.set(document, { left: window.scrollX, top: window.scrollY });
      }
    }
    if (event.kind === "keydown") target.dispatchEvent(new KeyboardEvent("keydown", { key: event.key, bubbles: true }));
    replaying = false;
  }

  function showNotFound(): void {
    const toast = document.createElement("div");
    toast.textContent = "対応なし";
    toast.style.cssText = "position:fixed;z-index:2147483647;left:50%;top:16px;transform:translateX(-50%);background:#d92d20;color:white;padding:10px 14px;border-radius:8px;font:14px sans-serif";
    document.body.append(toast);
    setTimeout(() => toast.remove(), 2000);
  }

  function untryPart(board: string): void {
    const saved = triedParts.get(board);
    if (!saved) return;
    const current = document.querySelector(`[data-uai-id="${CSS.escape(saved.element.getAttribute("data-uai-id") || "")}"]`);
    current?.replaceWith(saved.element);
    saved.style?.remove();
    saved.script?.remove();
    for (const link of saved.disabled) link.disabled = false;
    triedParts.delete(board);
  }

  function tryPart(board: string, target: string, html: string, css: string, js: string): void {
    untryPart(board);
    const escaped = target.replace(/["\\]/g, "\\$&");
    const element = document.querySelector(`[data-uai-id="${escaped}"]`);
    if (!element) {
      send({ source: "uai", type: "tryFailed", pane: "after", board, reason: "対象の要素が見つかりません" });
      return;
    }
    const template = document.createElement("template");
    template.innerHTML = html;
    element.replaceWith(template.content);
    let style: HTMLStyleElement | null = null;
    if (css) {
      style = document.createElement("style");
      style.dataset.uaiTry = board;
      style.textContent = css;
      document.head.append(style);
    }
    let script: HTMLScriptElement | null = null;
    if (js) {
      script = document.createElement("script");
      script.dataset.uaiTry = board;
      script.textContent = js;
      document.body.append(script);
    }
    // 前に書き込んだ同じお題の CSS が残っていると見た目が混ざるので、試している間は止める
    const disabled = Array.from(document.querySelectorAll<HTMLLinkElement>(`link[data-uai-part="${CSS.escape(board)}"]`)).filter((link) => !link.disabled);
    for (const link of disabled) link.disabled = true;
    triedParts.set(board, { element, style, script, disabled });
  }

  addEventListener("message", (message: MessageEvent) => {
    if (!isUaiMessage(message.data)) return;
    const data = message.data;
    if ("pane" in data && data.pane !== currentPane) return;
    handleDebugMessage(data);
    if (data.type === "tryPart") tryPart(data.board, data.target, data.html, data.css, data.js);
    if (data.type === "untryPart") untryPart(data.board);
    if (data.type === "replay") replay(data.event);
    if (data.type === "selectRect") selectRect(currentPane, data.rect);
    if (data.type === "navigate") location.href = new URL(`/pane/${currentPane}/${data.path}`, location.origin).href;
    if (data.type === "setRate") { rate = data.rate; applyToNew(); }
    if (data.type === "pause") { paused = true; applyToNew(); reportAnimations(); }
    if (data.type === "play") { paused = false; resumeAll(); }
    if (data.type === "step" && paused) {
      for (const animation of document.getAnimations()) {
        if (typeof animation.currentTime === "number") animation.currentTime += 1000 / 60;
      }
    }
    if (data.type === "seek" && paused) {
      const group = startGroup.length ? startGroup : document.getAnimations();
      let maxMs = 0;
      for (const animation of group) {
        animation.currentTime = data.ms;
        const timing = animation.effect?.getComputedTiming();
        const end = timing?.endTime;
        if (typeof end === "number") maxMs = Math.max(maxMs, end);
      }
      send({ source: "uai", type: "animations", pane: currentPane, maxMs });
    }
    if (data.type === "setDevice") {
      const { top, right, bottom, left } = data.safeArea;
      document.documentElement.style.setProperty("--uai-safe-top", `${top}px`);
      document.documentElement.style.setProperty("--uai-safe-right", `${right}px`);
      document.documentElement.style.setProperty("--uai-safe-bottom", `${bottom}px`);
      document.documentElement.style.setProperty("--uai-safe-left", `${left}px`);
    }
    if (data.type === "setMode") {
      exitSelectMode();
      exitBucketMode();
      exitMoveMode();
      if (data.mode === "select") enterSelectMode(currentPane);
      if (data.mode === "bucket") enterBucketMode(currentPane);
      if (data.mode === "move") enterMoveMode(currentPane);
    }
    if (data.type === "bucketConfig") setBucketConfig({ color: data.color, property: data.property, scope: data.scope, eyedropper: data.eyedropper });
    if (data.type === "applyEdits") {
      for (const edit of data.edits as Edit[]) {
        applyBucketEdit(edit);
        applyMoveEdit(edit);
      }
    }
    if (data.type === "highlight") highlight(data.ids);
    if (data.type === "clearHighlight") clearHighlight();
    if (data.type === "notFound") showNotFound();
  });

  addEventListener("hashchange", () => send({ source: "uai", type: "navigated", pane: currentPane, path: getPanePath() }));
  if (currentPane === "after") {
    document.addEventListener("contextmenu", (event) => {
      if (isSelecting() || isBucketMode()) return;
      const target = event.target instanceof Element ? event.target : null;
      const element = target?.closest("[data-uai-id]");
      if (!element) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      send({
        source: "uai",
        type: "partMenu",
        pane: "after",
        id: element.getAttribute("data-uai-id") || "",
        path: getPanePath(),
        x: event.clientX,
        y: event.clientY,
        width: rect.width,
        height: rect.height
      });
    });
  }
  send({ source: "uai", type: "navigated", pane: currentPane, path: getPanePath() });
  installViewInput(currentPane, send);
  reportReady();
}
