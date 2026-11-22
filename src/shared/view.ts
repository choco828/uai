// 比較画面の拡大縮小と移動の計算。左右の画面は同じ状態を共有する。

export interface Size { width: number; height: number }
export interface Point { x: number; y: number }

/** zoom は「全体表示の倍率」に対する比。pan は全体表示の中央からのずれ(px)。 */
export interface ViewState { zoom: number; panX: number; panY: number }

export interface ViewLayout { scale: number; x: number; y: number }

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;
export const FIT_MARGIN = 32;
export const DEFAULT_VIEW: ViewState = Object.freeze({ zoom: 1, panX: 0, panY: 0 });

const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 800;
const WHEEL_SENSITIVITY = 0.0015;
const MAX_WHEEL_STEP = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function fitScale(viewport: Size, device: Size): number {
  const scale = Math.min((viewport.width - FIT_MARGIN) / device.width, (viewport.height - FIT_MARGIN) / device.height, 1);
  return clamp(scale, MIN_SCALE, 1);
}

export function layoutView(viewport: Size, device: Size, view: ViewState): ViewLayout {
  const scale = clamp(fitScale(viewport, device) * view.zoom, MIN_SCALE, MAX_SCALE);
  return {
    scale,
    x: (viewport.width - device.width * scale) / 2 + view.panX,
    y: (viewport.height - device.height * scale) / 2 + view.panY
  };
}

/** anchor(画面枠の中の座標)の下にあるモック上の点を動かさずに、倍率を factor 倍にする。 */
export function zoomView(viewport: Size, device: Size, view: ViewState, factor: number, anchor: Point): ViewState {
  const current = layoutView(viewport, device, view);
  const point = { x: (anchor.x - current.x) / current.scale, y: (anchor.y - current.y) / current.scale };
  const scale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
  const x = anchor.x - point.x * scale;
  const y = anchor.y - point.y * scale;
  return {
    zoom: scale / fitScale(viewport, device),
    panX: x - (viewport.width - device.width * scale) / 2,
    panY: y - (viewport.height - device.height * scale) / 2
  };
}

export function panView(view: ViewState, dx: number, dy: number): ViewState {
  return { ...view, panX: view.panX + dx, panY: view.panY + dy };
}

/** WheelEvent の deltaY / deltaMode から、1 回分の拡大率を求める。 */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * LINE_HEIGHT_PX : deltaMode === 2 ? deltaY * PAGE_HEIGHT_PX : deltaY;
  return clamp(Math.exp(-pixels * WHEEL_SENSITIVITY), 1 / MAX_WHEEL_STEP, MAX_WHEEL_STEP);
}
