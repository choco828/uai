import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";
import { Toolbar } from "./toolbar.js";
import { SyncRelay } from "./sync-relay.js";
import { InstructionsPanel } from "./instructions-panel.js";
import { ToolModeController } from "./tool-mode.js";
import { EditRelay } from "./edit-relay.js";
import { ReportPanel } from "./report-panel.js";
import { Recorder } from "./recorder.js";
import { PortBadge } from "./port-badge.js";
import { DebugWindows } from "./debug-windows.js";
import { CanvasView } from "./canvas/canvas-view.js";
import { cardIdOfWindow } from "./canvas/cards.js";
import { decorateIcons } from "./icons.js";
import { installTooltips } from "./tooltip.js";

interface StateApi {
  target: string;
  devices: import("../../core/devices.js").DevicePreset[];
  defaultDevice: string;
  beforeDir: string;
  afterDir: string;
  hasGit: boolean;
}

const relay = new SyncRelay();
let relayEnabled = true;
let currentState: StateApi | null = null;
let shellState: { rate: number; paused: boolean } = { rate: 1, paused: false };
const animationMaxes = new Map<string, number>();

let toastTimer: number | undefined;

function showToast(message: string): void {
  const toast = document.querySelector("#toast") as HTMLElement;
  toast.textContent = message;
  toast.classList.add("show");
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("show");
    toastTimer = undefined;
  }, 3000);
}

function sendTo(pane: PaneName, message: UaiMessage): void {
  const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement | null;
  frame?.contentWindow?.postMessage(message, location.origin);
  if (pane === "after" && ["setRate", "pause", "play", "step", "seek", "debugInvoke"].includes(message.type)) {
    document.querySelectorAll<HTMLIFrameElement>(".canvas-card iframe").forEach((card) => card.contentWindow?.postMessage(message, location.origin));
  }
}

function sendBoth(before: UaiMessage, after: UaiMessage): void {
  sendTo("before", before);
  sendTo("after", after);
}

async function refreshState(): Promise<void> {
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("画面状態を取得できませんでした");
  currentState = await response.json() as StateApi;
}

async function sendDebugValuesToCard(): Promise<void> {
  try {
    const response = await fetch("/api/debug-values");
    if (!response.ok) throw new Error("デバッグ値を取得できませんでした");
    const values = await response.json() as Record<string, Record<string, import("../../shared/debug.js").DebugStoredControl>>;
    for (const [panel, controls] of Object.entries(values)) {
      for (const [label, control] of Object.entries(controls)) {
        const value = control.type === "toggle" ? control.before : (control.linked ? control.before : control.after);
        document.querySelectorAll<HTMLIFrameElement>(".canvas-card iframe").forEach((card) => {
          card.contentWindow?.postMessage({
            source: "uai", type: "debugInvoke", pane: "after", panel, label, value
          } satisfies UaiMessage, location.origin);
        });
      }
    }
  } catch (cause) {
    showToast(cause instanceof Error ? cause.message : "デバッグ値をカードに送信できませんでした");
  }
}

decorateIcons();
installTooltips();
const canvas: CanvasView = new CanvasView(sendTo, showToast, (): boolean => toolMode.isActive());
const toolbar = new Toolbar(
  (enabled) => { relayEnabled = enabled; relay.setEnabled(enabled); },
  (rate) => {
    shellState = { ...shellState, rate };
    sendBoth({ source: "uai", type: "setRate", pane: "before", rate }, { source: "uai", type: "setRate", pane: "after", rate });
  },
  (paused) => {
    shellState = { ...shellState, paused };
    paused
      ? sendBoth({ source: "uai", type: "pause", pane: "before" }, { source: "uai", type: "pause", pane: "after" })
      : sendBoth({ source: "uai", type: "play", pane: "before" }, { source: "uai", type: "play", pane: "after" });
  },
  () => sendBoth({ source: "uai", type: "step", pane: "before" }, { source: "uai", type: "step", pane: "after" }),
  (ms) => sendBoth({ source: "uai", type: "seek", pane: "before", ms }, { source: "uai", type: "seek", pane: "after", ms })
);

const editRelay = new EditRelay(sendTo, showToast, (pane) => canvas.getDevice(pane));
const instructionsPanel: InstructionsPanel = new InstructionsPanel(showToast, (item) => {
  if (item.screen.startsWith("card:")) canvas.reloadCard(item.screen);
  else canvas.reload("after");
}, (pane) => canvas.getDevice(pane));
const toolMode: ToolModeController = new ToolModeController(instructionsPanel, sendTo, (pane) => {
  canvas.tools.set("pointer");
  canvas.enterIfNone(pane);
}, () => canvas.getEnteredCardId(), () => canvas.tools.current);
canvas.tools.subscribe(() => toolMode.canvasToolChanged());
canvas.onWindowExit(() => toolMode.reset());
canvas.onCanvasToolSelected(() => toolMode.reset());
canvas.setEditHistoryHandlers({
  undo: async (entry) => {
    try {
      const response = await fetch(`/api/instructions/${encodeURIComponent(entry.id)}`, { method: "DELETE" });
      if (response.status === 409) { showToast("AI が対応中のため戻せません"); return "blocked"; }
      if (response.status === 404) return "missing";
      if (!response.ok) { showToast("モック修正を戻せませんでした"); return "failed"; }
      canvas.reloadEditTarget(entry.target);
      return "done";
    } catch {
      showToast("モック修正を戻せませんでした");
      return "failed";
    }
  },
  redo: async (entry) => {
    try {
      const response = await fetch("/api/instructions", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry.body)
      });
      if (!response.ok) { showToast("モック修正をやり直せませんでした"); return null; }
      const instruction = await response.json() as { id: string };
      canvas.reloadEditTarget(entry.target);
      return instruction.id;
    } catch {
      showToast("モック修正をやり直せませんでした");
      return null;
    }
  }
});
const recorder = new Recorder(showToast, (pane) => canvas.getDevice(pane));
const portBadge = new PortBadge(showToast);
const debugWindows = new DebugWindows(sendTo, showToast);
const reportPanel = new ReportPanel(showToast, () => instructionsPanel.toggle(false), (pane, message) => sendTo(pane, message));

window.addEventListener("message", (message: MessageEvent) => {
  if (!isUaiMessage(message.data)) return;
  const data = message.data;
  debugWindows.handleMessage(data);
  recorder.observe(data);
  if (data.type === "cardReady") {
    canvas.handleCardReady(data.card);
    toolMode.restoreCard(data.card);
    void editRelay.applyOnCardReady(data.card);
    sendTo("after", { source: "uai", type: "setRate", pane: "after", rate: shellState.rate });
    if (shellState.paused) sendTo("after", { source: "uai", type: "pause", pane: "after" });
    void sendDebugValuesToCard();
  }
  if (data.type === "cardSize") canvas.handleCardSize(data.card, data.width, data.height);
  if (data.type === "tryFailed") canvas.handleTryFailed(data.board);
  if (data.type === "partMenu") canvas.handlePartMenu(data);
  if (data.type === "viewZoom") canvas.handleViewZoom(data.pane, data);
  if (data.type === "viewPan") canvas.handleViewPan(data.dx, data.dy);
  if (data.type === "navigated") {
    const frame = document.querySelector(`#${data.pane}-frame`) as HTMLIFrameElement;
    frame.dataset.currentPath = data.path;
    if (relayEnabled && !toolMode.isActive() && data.path) {
      const target = data.pane === "before" ? "after" : "before";
      const targetFrame = document.querySelector(`#${target}-frame`) as HTMLIFrameElement;
      if (targetFrame.dataset.currentPath !== data.path) sendTo(target, { source: "uai", type: "navigate", pane: target, path: data.path });
    }
  }
  if (data.type === "event" && !toolMode.isActive()) relay.handle(data, sendTo);
  if (data.type === "ready") {
    sendTo(data.pane, { source: "uai", type: "setRate", pane: data.pane, rate: shellState.rate });
    canvas.handleReady(data.pane);
    if (shellState.paused) sendTo(data.pane, { source: "uai", type: "pause", pane: data.pane });
    toolMode.restore(data.pane);
    void editRelay.applyOnReady(data.pane, data.path);
  }
  if (data.type === "selection") {
    const card = cardIdOfWindow(message.source);
    toolMode.handleSelection(card ? "after" : data.pane, card || data.path, data.rect, data.elements);
  }
  if (data.type === "selectCancel") toolMode.handleCancel(data.pane);
  if (data.type === "key") {
    document.dispatchEvent(new KeyboardEvent("keydown", {
      key: data.key, ctrlKey: data.ctrlKey, metaKey: data.metaKey, shiftKey: data.shiftKey, bubbles: true, cancelable: true
    }));
  }
  if (data.type === "edit") {
    const card = cardIdOfWindow(message.source);
    if (card) {
      void editRelay.postEdit("after", card, data.edit, data.elements, card).then((result) => {
        if (result) canvas.recordEdit({ kind: "edit", id: result.instruction.id, body: result.body, target: { kind: "card", card } });
      });
      instructionsPanel.reveal();
      return;
    }
    const frame = document.querySelector(`#${data.pane}-frame`) as HTMLIFrameElement;
    void editRelay.postEdit(data.pane, frame.dataset.currentPath || "index.html", data.edit, data.elements).then((result) => {
      if (result) canvas.recordEdit({ kind: "edit", id: result.instruction.id, body: result.body, target: { kind: "pane", pane: data.pane } });
    });
    instructionsPanel.reveal();
  }
  if (data.type === "animations") {
    animationMaxes.set(data.card ? `card:${data.card}` : data.pane, data.maxMs);
    toolbar.setAnimationMax(Math.max(0, ...animationMaxes.values()));
  }
  if (data.type === "notFound") sendTo(data.pane, { source: "uai", type: "notFound", pane: data.pane });
});

const socket = new WebSocket(`ws://${location.host}/ws`);
socket.addEventListener("message", (event) => {
  try {
    const message = JSON.parse(event.data) as { type: string; pane?: PaneName; id?: string };
    if (message.type === "reload" && message.pane) canvas.reload(message.pane);
    if (message.type === "state") void refreshState();
    if (message.type === "state" || message.type === "portQueue") void portBadge.refresh();
    if (message.type === "instructions") void instructionsPanel.refresh();
    if (message.type === "report" && message.id) void reportPanel.open(message.id);
    if (message.type === "boards") canvas.refreshBoards();
    if (message.type === "checkpoints") canvas.refreshCheckpoints();
  } catch {
    showToast("サーバー通知を処理できませんでした");
  }
});

// iframe の読み込みは、メッセージを受け取る準備ができてから始める。
// HTML に src を書くと、iframe のほうが先にデバッグ窓などの知らせを送ってしまい、取りこぼすため
for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe[data-src]"))) {
  if (!frame.getAttribute("src") && frame.dataset.src) frame.src = frame.dataset.src;
}

window.addEventListener("uai-scenarios-changed", () => { void reportPanel.refreshScenarios(); });
canvas.start().catch((cause) => showToast(cause instanceof Error ? cause.message : "キャンバスを開始できませんでした"));
refreshState().catch((cause) => showToast(cause instanceof Error ? cause.message : "画面状態を取得できませんでした"));
