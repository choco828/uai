import type { ElementInfo } from "./describe.js";
import type { Edit } from "./edits.js";
import type { DebugPanelDef, DebugValue } from "./debug.js";

export type PaneName = "before" | "after";

export interface SyncEvent {
  kind: "click" | "input" | "change" | "scroll" | "keydown";
  id?: string;
  coordinate?: { rx: number; ry: number };
  value?: string;
  checked?: boolean;
  scrollTopRatio?: number;
  scrollLeftRatio?: number;
  key?: string;
  timestamp: number;
}

export type UaiMessage =
  | { source: "uai"; type: "ready"; pane: PaneName; path: string }
  | { source: "uai"; type: "debugPanels"; pane: PaneName; panels: DebugPanelDef[] }
  | { source: "uai"; type: "debugInvoke"; pane: PaneName; panel: string; label: string; value?: DebugValue }
  | { source: "uai"; type: "event"; pane: PaneName; event: SyncEvent }
  | { source: "uai"; type: "navigated"; pane: PaneName; path: string }
  | { source: "uai"; type: "animations"; pane: PaneName; maxMs: number; card?: string }
  | { source: "uai"; type: "key"; pane: PaneName; key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; card?: string }
  | { source: "uai"; type: "replay"; pane: PaneName; event: SyncEvent }
  | { source: "uai"; type: "navigate"; pane: PaneName; path: string }
  | { source: "uai"; type: "setRate"; pane: PaneName; rate: number }
  | { source: "uai"; type: "pause"; pane: PaneName }
  | { source: "uai"; type: "play"; pane: PaneName }
  | { source: "uai"; type: "step"; pane: PaneName }
  | { source: "uai"; type: "seek"; pane: PaneName; ms: number }
  | { source: "uai"; type: "setDevice"; pane: PaneName; safeArea: { top: number; right: number; bottom: number; left: number } }
  | { source: "uai"; type: "setMode"; pane: PaneName; mode: "normal" | "select" | "bucket" | "move" }
  | { source: "uai"; type: "bucketConfig"; pane: PaneName; color: string; property: "background-color" | "color" | "border-color"; scope: "element" | "token"; eyedropper: boolean }
  | { source: "uai"; type: "tokens"; pane: PaneName; tokens: Array<{ name: string; value: string }> }
  | { source: "uai"; type: "edit"; pane: PaneName; edit: Edit; elements: ElementInfo[] }
  | { source: "uai"; type: "eyedrop"; pane: PaneName; color: string }
  | { source: "uai"; type: "applyEdits"; pane: PaneName; edits: Edit[] }
  | { source: "uai"; type: "highlight"; pane: PaneName; ids: string[] }
  | { source: "uai"; type: "clearHighlight"; pane: PaneName }
  | { source: "uai"; type: "selection"; pane: PaneName; path: string; rect: [number, number, number, number]; elements: ElementInfo[] }
  | { source: "uai"; type: "selectRect"; pane: PaneName; rect: [number, number, number, number] }
  | { source: "uai"; type: "selectCancel"; pane: PaneName }
  | { source: "uai"; type: "notFound"; pane: PaneName }
  | { source: "uai"; type: "viewZoom"; pane: PaneName; deltaY: number; deltaMode: number; x: number; y: number }
  | { source: "uai"; type: "viewPan"; pane: PaneName; dx: number; dy: number }
  | { source: "uai"; type: "cardReady"; card: string }
  | { source: "uai"; type: "cardSize"; card: string; width: number; height: number }
  | { source: "uai"; type: "tryPart"; pane: "after"; board: string; target: string; html: string; css: string; js: string }
  | { source: "uai"; type: "untryPart"; pane: "after"; board: string }
  | { source: "uai"; type: "tryFailed"; pane: "after"; board: string; reason: string }
  | { source: "uai"; type: "partMenu"; pane: "after"; id: string; path: string; x: number; y: number; width: number; height: number };

export function isUaiMessage(value: unknown): value is UaiMessage {
  if (!value || typeof value !== "object") return false;
  return (value as { source?: unknown }).source === "uai";
}
