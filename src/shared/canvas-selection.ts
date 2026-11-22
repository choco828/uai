import type { CanvasRect } from "./canvas-snap.js";

export interface WindowFrameOrigin { x: number; y: number; scale: number }

/** キャンバス矩形を窓内 iframe の端末 px に変換する。 */
export function canvasRectToIframe(rect: CanvasRect, window: WindowFrameOrigin, border: number, titleHeight: number): [number, number, number, number] {
  return [
    (rect.x - window.x) / window.scale - border,
    (rect.y - window.y) / window.scale - border - titleHeight,
    rect.width / window.scale,
    rect.height / window.scale
  ];
}
