import type { CanvasObject, CanvasState } from "../../../shared/canvas-model.js";

// メモと参考画像(キャンバスの追加オブジェクト)の共通処理。
export type ExtraKind = "note" | "image";

export function extraKindOf(object: CanvasObject | undefined): ExtraKind | null {
  if (!object) return null;
  return object.kind === "note" || object.kind === "image" ? object.kind : null;
}

export function isExtraObject(object: CanvasObject | undefined): boolean {
  return extraKindOf(object) !== null;
}

/** note:<8 文字> / image:<8 文字> */
export function newObjectId(kind: ExtraKind): string {
  const random = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Math.random().toString(16).slice(2).padEnd(8, "0");
  return `${kind}:${random.slice(0, 8)}`;
}

/** メモの色など、canvas-model に専用の更新関数がない項目を差し替える */
export function updateFields(state: CanvasState, id: string, fields: Record<string, unknown>): CanvasState {
  return { ...state, objects: state.objects.map((object) => object.id === id ? { ...object, ...fields } : object) };
}

export function textOf(object: CanvasObject): string {
  return typeof object.text === "string" ? object.text : "";
}

export function stringField(object: CanvasObject, key: string, fallback: string): string {
  const value = object[key];
  return typeof value === "string" ? value : fallback;
}

export function numberField(object: CanvasObject, key: string, fallback: number): number {
  const value = object[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
