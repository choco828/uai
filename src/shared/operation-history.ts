import { HISTORY_LIMIT } from "./canvas-model.js";
import type { ElementInfo } from "./describe.js";
import type { Edit } from "./edits.js";
import type { PaneName } from "./protocol.js";

export interface EditRequestBody {
  comment: string;
  pane: PaneName;
  screen: string;
  device: string;
  rect: [number, number, number, number];
  elements: ElementInfo[];
  edit: Edit;
}

export type EditTarget = { kind: "pane"; pane: PaneName } | { kind: "card"; card: string };
export type OperationEntry = { kind: "canvas" } | { kind: "edit"; id: string; body: EditRequestBody; target: EditTarget };
export interface OperationHistory { past: OperationEntry[]; future: OperationEntry[] }

export function createOperationHistory(): OperationHistory { return { past: [], future: [] }; }

export function pushOperation(history: OperationHistory, entry: OperationEntry): OperationHistory {
  return { past: [...history.past, entry].slice(-HISTORY_LIMIT), future: [] };
}

export function undoOperation(history: OperationHistory): OperationHistory {
  const item = history.past.at(-1);
  return item ? { past: history.past.slice(0, -1), future: [...history.future, item] } : history;
}

export function redoOperation(history: OperationHistory): OperationHistory {
  const item = history.future.at(-1);
  return item ? { past: [...history.past, item].slice(-HISTORY_LIMIT), future: history.future.slice(0, -1) } : history;
}

export function discardLatestOperation(history: OperationHistory): OperationHistory {
  return history.past.length ? { ...history, past: history.past.slice(0, -1) } : history;
}

export function replaceLatestOperation(history: OperationHistory, entry: OperationEntry): OperationHistory {
  return history.past.length ? { ...history, past: [...history.past.slice(0, -1), entry] } : history;
}
