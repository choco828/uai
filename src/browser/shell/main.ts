import type { DevicePreset } from "../../core/devices.js";
import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";
import { Toolbar } from "./toolbar.js";
import { Panes } from "./panes.js";
import { SyncRelay } from "./sync-relay.js";
import { InstructionsPanel } from "./instructions-panel.js";
import { ToolModeController } from "./tool-mode.js";
import { EditRelay } from "./edit-relay.js";
import { ReportPanel } from "./report-panel.js";
import { Recorder } from "./recorder.js";
import { PortBadge } from "./port-badge.js";

interface StateApi {
  target: string;
  devices: DevicePreset[];
  defaultDevice: string;
  activeSnapshot: string | null;
  snapshots: Array<{ name: string; createdAt: string }>;
  hasGit: boolean;
}

const relay = new SyncRelay();
const panes = new Panes(() => relayEnabled);
let relayEnabled = true;
let currentState: StateApi | null = null;
let shellState: { rate: number; paused: boolean; device: DevicePreset | null } = { rate: 1, paused: false, device: null };

const toolbar = new Toolbar(
  (device) => {
    shellState = { ...shellState, device };
    panes.setDevice(device);
  },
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
  (ms) => sendBoth({ source: "uai", type: "seek", pane: "before", ms }, { source: "uai", type: "seek", pane: "after", ms }),
  snapshot,
  adopt,
  reject
);

const editRelay = new EditRelay(sendTo, showToast);
const instructionsPanel = new InstructionsPanel(showToast, () => panes.reload("after"));
const selectMode = new ToolModeController(instructionsPanel, sendTo);
const recorder = new Recorder(showToast);
const portBadge = new PortBadge(showToast);
document.querySelector("#fix")?.addEventListener("click", () => { void instructionsPanel.sendDrafts(true); });

async function refreshState(): Promise<void> {
  const response = await fetch("/api/state");
  if (!response.ok) throw new Error("画面状態を取得できませんでした");
  currentState = await response.json() as StateApi;
  document.querySelector("#before-title")!.textContent = currentState.activeSnapshot
    ? `変更前(${currentState.activeSnapshot})`
    : "変更前(スナップショットなし: 現在と同じ)";
  if (!toolbar) return;
  toolbar.setDevices(currentState.devices, currentState.defaultDevice);
}

function sendTo(pane: PaneName, message: UaiMessage): void {
  const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement | null;
  frame?.contentWindow?.postMessage(message, location.origin);
}

function sendBoth(before: UaiMessage, after: UaiMessage): void {
  sendTo("before", before);
  sendTo("after", after);
}

function showToast(message: string): void {
  const toast = document.querySelector("#toast") as HTMLElement;
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 3000);
}

async function snapshot(): Promise<void> {
  try {
    const response = await fetch("/api/snapshot", { method: "POST" });
    const value = await response.json() as { name?: string; error?: string };
    if (!response.ok) throw new Error(value.error || "スナップショットを作成できませんでした");
    showToast(`スナップショットを作成しました: ${value.name}`);
  } catch (cause) {
    showToast(cause instanceof Error ? cause.message : "スナップショットを作成できませんでした");
  }
}

async function adopt(): Promise<void> {
  try {
    const response = await fetch("/api/adopt", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const value = await response.json() as { ok?: boolean; snapshot?: string; gitError?: string; error?: string };
    if (!response.ok || !value.ok) throw new Error(value.error || "採用できませんでした");
    showToast(value.gitError ? `採用しました（git エラー: ${value.gitError}）` : `採用しました: ${value.snapshot}`);
  } catch (cause) {
    showToast(cause instanceof Error ? cause.message : "採用できませんでした");
  }
}

async function reject(): Promise<void> {
  try {
    const response = await fetch("/api/reject", { method: "POST" });
    const value = await response.json() as { ok?: boolean; error?: string };
    if (!response.ok || !value.ok) throw new Error(value.error || "却下できませんでした");
    showToast("スナップショットまで戻しました");
  } catch (cause) {
    showToast(cause instanceof Error ? cause.message : "却下できませんでした");
  }
}

window.addEventListener("message", (message: MessageEvent) => {
  if (!isUaiMessage(message.data)) return;
  const data = message.data;
  recorder.observe(data);
  if (data.type === "navigated") {
    const frame = document.querySelector(`#${data.pane}-frame`) as HTMLIFrameElement;
    frame.dataset.currentPath = data.path;
    if (relayEnabled && !selectMode.isActive() && data.path) {
      const target = data.pane === "before" ? "after" : "before";
      const targetFrame = document.querySelector(`#${target}-frame`) as HTMLIFrameElement;
      if (targetFrame.dataset.currentPath !== data.path) {
        sendTo(target, { source: "uai", type: "navigate", pane: target, path: data.path });
      }
    }
  }
  if (data.type === "event") {
    if (!selectMode.isActive()) relay.handle(data, sendTo);
  }
  if (data.type === "ready") {
    sendTo(data.pane, { source: "uai", type: "setRate", pane: data.pane, rate: shellState.rate });
    if (shellState.device) {
      sendTo(data.pane, { source: "uai", type: "setDevice", pane: data.pane, safeArea: shellState.device.safeArea });
    }
    if (shellState.paused) sendTo(data.pane, { source: "uai", type: "pause", pane: data.pane });
    selectMode.restore(data.pane);
    void editRelay.applyOnReady(data.pane, data.path);
  }
  if (data.type === "selection") selectMode.handleSelection(data.pane, data.path, data.rect, data.elements);
  if (data.type === "selectCancel") selectMode.handleCancel(data.pane);
  if (data.type === "edit") {
    const frame = document.querySelector(`#${data.pane}-frame`) as HTMLIFrameElement;
    void editRelay.postEdit(data.pane, frame.dataset.currentPath || "index.html", data.edit, data.elements);
    instructionsPanel.toggle(true);
  }
  if (data.type === "animations") toolbar.setAnimationMax(data.maxMs);
  if (data.type === "notFound") sendTo(data.pane, { source: "uai", type: "notFound", pane: data.pane });
});

const socket = new WebSocket(`ws://${location.host}/ws`);
socket.addEventListener("message", (event) => {
  try {
    const message = JSON.parse(event.data) as { type: string; pane?: "before" | "after" };
    if (message.type === "reload" && message.pane) panes.reload(message.pane);
    if (message.type === "state") void refreshState();
    if (message.type === "state" || message.type === "portQueue") void portBadge.refresh();
    if (message.type === "instructions") {
      void instructionsPanel.refresh();
    }
  } catch {
    showToast("サーバー通知を処理できませんでした");
  }
});

window.addEventListener("resize", () => {
  if (currentState) {
    const device = currentState.devices.find((item) => item.id === (document.querySelector("#device") as HTMLSelectElement).value);
    if (device) panes.setDevice(device);
  }
});

refreshState().catch((cause) => showToast(cause instanceof Error ? cause.message : "画面状態を取得できませんでした"));

const reportPanel = new ReportPanel(showToast, () => instructionsPanel.toggle(false), (pane, message) => sendTo(pane, message));
document.querySelector("#toggle-instructions")?.addEventListener("click", () => reportPanel.close());
socket.addEventListener("message", (event) => {
  try {
    const message = JSON.parse(event.data) as { type?: string; id?: string };
    if (message.type === "report" && message.id) void reportPanel.open(message.id);
  } catch { showToast("評価通知を処理できませんでした"); }
});
window.addEventListener("uai-scenarios-changed", () => { void reportPanel.refreshScenarios(); });
