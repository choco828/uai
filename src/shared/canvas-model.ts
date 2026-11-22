// キャンバス(変更前・変更後の窓、後の段階で案のカードやメモ)の状態と、その更新。
// DOM には触れない。更新はすべて新しいオブジェクトを返す。
// 座標の約束: 画面座標 = キャンバス座標 × camera.zoom + (camera.x, camera.y)
// (CSS の `translate(x, y) scale(zoom)`、transform-origin: 0 0 と同じ)

export interface Size { width: number; height: number }
export interface Point { x: number; y: number }
export interface Camera { x: number; y: number; zoom: number }

export interface CanvasObject {
  id: string;
  /** "window"。後の段階で "card" / "note" / "image" / "stroke" が増える */
  kind: string;
  x: number;
  y: number;
  scale: number;
  device: string;
  visible: boolean;
  locked: boolean;
  [key: string]: unknown;
}

/** objects の並び = 重なり順(末尾が最前面) */
export interface CanvasState {
  objects: CanvasObject[];
  camera: Camera;
  trials: Record<string, string>;
}

export interface History {
  past: CanvasState[];
  present: CanvasState;
  future: CanvasState[];
}

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 4;
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
export const HISTORY_LIMIT = 100;
export const WINDOW_GAP = 48;
export const FIT_PADDING = 48;
const DEFAULT_CAMERA: Camera = Object.freeze({ x: 0, y: 0, zoom: 1 });

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function defaultCanvas(defaultDevice: string, devices: ReadonlyArray<{ id: string; width: number }>): CanvasState {
  const device = devices.find((item) => item.id === defaultDevice) || devices[0];
  const width = device?.width ?? 400;
  const base = { kind: "window", y: 0, scale: 1, device: defaultDevice, visible: true, locked: false };
  return {
    objects: [
      { ...base, id: "before", x: 0 },
      { ...base, id: "after", x: width + WINDOW_GAP }
    ],
    camera: DEFAULT_CAMERA,
    trials: {}
  };
}

function mapObjects(state: CanvasState, ids: ReadonlyArray<string>, update: (object: CanvasObject) => CanvasObject): CanvasState {
  const selected = new Set(ids);
  return { ...state, objects: state.objects.map((object) => selected.has(object.id) ? update(object) : object) };
}

export function findObject(state: CanvasState, id: string): CanvasObject | undefined {
  return state.objects.find((object) => object.id === id);
}

export function moveObjects(state: CanvasState, ids: ReadonlyArray<string>, dx: number, dy: number): CanvasState {
  return mapObjects(state, ids, (object) => object.locked ? object : { ...object, x: object.x + dx, y: object.y + dy });
}

export function setPosition(state: CanvasState, id: string, x: number, y: number): CanvasState {
  return mapObjects(state, [id], (object) => object.locked ? object : { ...object, x, y });
}

export function setScale(state: CanvasState, id: string, scale: number): CanvasState {
  return mapObjects(state, [id], (object) => ({ ...object, scale: clamp(scale, MIN_SCALE, MAX_SCALE) }));
}

export function setDevice(state: CanvasState, id: string, device: string): CanvasState {
  return mapObjects(state, [id], (object) => ({ ...object, device }));
}

export function setVisible(state: CanvasState, id: string, visible: boolean): CanvasState {
  return mapObjects(state, [id], (object) => ({ ...object, visible }));
}

export function setLocked(state: CanvasState, id: string, locked: boolean): CanvasState {
  return mapObjects(state, [id], (object) => ({ ...object, locked }));
}

export function addObject(state: CanvasState, object: CanvasObject): CanvasState {
  if (findObject(state, object.id)) throw new Error(`同じ ID のオブジェクトがあります: ${object.id}`);
  return { ...state, objects: [...state.objects, object] };
}

export function removeObjects(state: CanvasState, ids: ReadonlyArray<string>): CanvasState {
  const removed = new Set(ids);
  return { ...state, objects: state.objects.filter((object) => !removed.has(object.id)) };
}

function swapStep(objects: CanvasObject[], selected: Set<string>, direction: 1 | -1): CanvasObject[] {
  const next = [...objects];
  const start = direction === 1 ? next.length - 2 : 1;
  for (let index = start; index >= 0 && index < next.length; index -= direction) {
    const neighbor = index + direction;
    if (selected.has(next[index].id) && !selected.has(next[neighbor].id)) {
      [next[index], next[neighbor]] = [next[neighbor], next[index]];
    }
  }
  return next;
}

export function bringForward(state: CanvasState, ids: ReadonlyArray<string>): CanvasState {
  return { ...state, objects: swapStep(state.objects, new Set(ids), 1) };
}

export function sendBackward(state: CanvasState, ids: ReadonlyArray<string>): CanvasState {
  return { ...state, objects: swapStep(state.objects, new Set(ids), -1) };
}

export function bringToFront(state: CanvasState, ids: ReadonlyArray<string>): CanvasState {
  const selected = new Set(ids);
  return { ...state, objects: [...state.objects.filter((item) => !selected.has(item.id)), ...state.objects.filter((item) => selected.has(item.id))] };
}

export function sendToBack(state: CanvasState, ids: ReadonlyArray<string>): CanvasState {
  const selected = new Set(ids);
  return { ...state, objects: [...state.objects.filter((item) => selected.has(item.id)), ...state.objects.filter((item) => !selected.has(item.id))] };
}

/** レイヤーパネルのドラッグ用。toIndex は objects の添字(0 が最背面) */
export function reorder(state: CanvasState, id: string, toIndex: number): CanvasState {
  const index = state.objects.findIndex((item) => item.id === id);
  if (index < 0) return state;
  const rest = state.objects.filter((item) => item.id !== id);
  const target = clamp(Math.trunc(toIndex), 0, rest.length);
  return { ...state, objects: [...rest.slice(0, target), state.objects[index], ...rest.slice(target)] };
}

export function toScreen(camera: Camera, point: Point): Point {
  return { x: point.x * camera.zoom + camera.x, y: point.y * camera.zoom + camera.y };
}

export function toCanvas(camera: Camera, point: Point): Point {
  return { x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom };
}

/** screenPoint の下にあるキャンバス上の点を動かさずに、倍率を factor 倍にする */
export function zoomAt(camera: Camera, factor: number, screenPoint: Point): Camera {
  const zoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const anchor = toCanvas(camera, screenPoint);
  return { x: screenPoint.x - anchor.x * zoom, y: screenPoint.y - anchor.y * zoom, zoom };
}

export function panCamera(camera: Camera, dx: number, dy: number): Camera {
  return { ...camera, x: camera.x + dx, y: camera.y + dy };
}

export function setCamera(state: CanvasState, camera: Camera): CanvasState {
  return { ...state, camera };
}

export function setTrial(state: CanvasState, board: string, letter: string | null): CanvasState {
  const trials = { ...(state.trials || {}) };
  if (letter === null) delete trials[board];
  else trials[board] = letter;
  return { ...state, trials };
}

/** 表示中の全オブジェクトが収まるカメラ。sizeOf は scale を掛ける前の大きさを返す */
export function fitAll(state: CanvasState, viewport: Size, sizeOf: (object: CanvasObject) => Size, padding = FIT_PADDING): Camera {
  const visible = state.objects.filter((item) => item.visible);
  if (!visible.length) return DEFAULT_CAMERA;
  const boxes = visible.map((object) => {
    const size = sizeOf(object);
    return { left: object.x, top: object.y, right: object.x + size.width * object.scale, bottom: object.y + size.height * object.scale };
  });
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const width = Math.max(1, Math.max(...boxes.map((box) => box.right)) - left);
  const height = Math.max(1, Math.max(...boxes.map((box) => box.bottom)) - top);
  const zoom = clamp(Math.min((viewport.width - padding * 2) / width, (viewport.height - padding * 2) / height, 1), MIN_ZOOM, MAX_ZOOM);
  return { x: (viewport.width - width * zoom) / 2 - left * zoom, y: (viewport.height - height * zoom) / 2 - top * zoom, zoom };
}

/** 画面の中央の点を動かさずに 100% にする */
export function resetZoom(camera: Camera, viewportCenter: Point): Camera {
  return zoomAt(camera, 1 / camera.zoom, viewportCenter);
}

function parseObject(value: unknown): CanvasObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("キャンバスのオブジェクトが正しくありません");
  const item = value as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id || typeof item.kind !== "string" || !isFiniteNumber(item.x) || !isFiniteNumber(item.y)) {
    throw new Error("キャンバスのオブジェクトには id、kind、x、y が必要です");
  }
  return {
    ...item,
    id: item.id,
    kind: item.kind,
    x: item.x,
    y: item.y,
    scale: clamp(isFiniteNumber(item.scale) ? item.scale : 1, MIN_SCALE, MAX_SCALE),
    device: typeof item.device === "string" ? item.device : "",
    visible: typeof item.visible === "boolean" ? item.visible : true,
    locked: typeof item.locked === "boolean" ? item.locked : false
  };
}

function parseCamera(value: unknown): Camera {
  if (value === undefined) return DEFAULT_CAMERA;
  const camera = value as Record<string, unknown> | null;
  if (!camera || typeof camera !== "object" || !isFiniteNumber(camera.x) || !isFiniteNumber(camera.y) || !isFiniteNumber(camera.zoom)) {
    throw new Error("キャンバスのカメラが正しくありません");
  }
  return { x: camera.x, y: camera.y, zoom: clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM) };
}

/** 保存された内容を検証する。知らない kind のオブジェクトも残す(後の段階で増えるため) */
export function parseCanvas(value: unknown): CanvasState {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("キャンバスの状態が正しくありません");
  const state = value as Record<string, unknown>;
  if (!Array.isArray(state.objects)) throw new Error("キャンバスのオブジェクト一覧が正しくありません");
  const objects = state.objects.map(parseObject);
  const ids = new Set(objects.map((object) => object.id));
  if (ids.size !== objects.length) throw new Error("キャンバスに同じ ID のオブジェクトがあります");
  let trials: Record<string, string> = {};
  if (state.trials && typeof state.trials === "object" && !Array.isArray(state.trials)) {
    for (const [board, letter] of Object.entries(state.trials as Record<string, unknown>)) {
      if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(board) && typeof letter === "string" && /^(original|[A-Z]+)$/.test(letter)) trials[board] = letter;
    }
  }
  return { objects, camera: parseCamera(state.camera), trials };
}

export function createHistory(present: CanvasState): History {
  return { past: [], present, future: [] };
}

export function commit(history: History, next: CanvasState): History {
  if (history.present === next) return history;
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

export function undo(history: History): History {
  if (!history.past.length) return history;
  return { past: history.past.slice(0, -1), present: history.past[history.past.length - 1], future: [history.present, ...history.future] };
}

export function redo(history: History): History {
  if (!history.future.length) return history;
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: history.future[0], future: history.future.slice(1) };
}

/** 履歴を残さずに今の状態だけを差し替える(カメラの変更やドラッグの途中経過) */
export function replacePresent(history: History, present: CanvasState): History {
  return { ...history, present };
}
