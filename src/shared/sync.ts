import type { SyncEvent } from "./protocol.js";

export function serializeSyncEvent(event: SyncEvent): string {
  return JSON.stringify(event);
}

export function parseSyncEvent(text: string): SyncEvent | null {
  try {
    const value = JSON.parse(text) as Partial<SyncEvent>;
    const kinds = ["click", "input", "change", "scroll", "keydown"];
    if (!value.kind || !kinds.includes(value.kind) || typeof value.timestamp !== "number") return null;
    if (value.id === undefined && value.coordinate === undefined) return null;
    return value as SyncEvent;
  } catch {
    return null;
  }
}

export function resolveTarget(id: string | undefined, coordinate: { rx: number; ry: number } | undefined): "id" | "coordinate" | null {
  if (id) return "id";
  if (coordinate && Number.isFinite(coordinate.rx) && Number.isFinite(coordinate.ry)) return "coordinate";
  return null;
}

export function toScrollRatio(pos: number, scrollSize: number, clientSize: number): number {
  const max = Math.max(0, scrollSize - clientSize);
  return max === 0 ? 0 : Math.min(1, Math.max(0, pos / max));
}

export function fromScrollRatio(ratio: number, scrollSize: number, clientSize: number): number {
  const max = Math.max(0, scrollSize - clientSize);
  return max === 0 ? 0 : Math.min(max, Math.max(0, ratio * max));
}
