import type { Point } from "./canvas-model.js";

export interface StrokeGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  points: Point[];
}

export interface StrokeLike {
  x: number;
  y: number;
  points: ReadonlyArray<Point>;
  size: number;
  scale?: number;
}

/** 点列を Ramer–Douglas–Peucker で間引き、キャンバス上の位置に正規化する。 */
export function prepareStroke(points: ReadonlyArray<Point>, tolerance = 0.75): StrokeGeometry {
  const simplified = simplifyStroke(points, tolerance).map((point) => ({ x: round(point.x), y: round(point.y) }));
  if (!simplified.length) return { x: 0, y: 0, width: 1, height: 1, points: [] };
  const left = Math.min(...simplified.map((point) => point.x));
  const top = Math.min(...simplified.map((point) => point.y));
  const right = Math.max(...simplified.map((point) => point.x));
  const bottom = Math.max(...simplified.map((point) => point.y));
  return {
    x: round(left), y: round(top), width: Math.max(1, round(right - left)), height: Math.max(1, round(bottom - top)),
    points: simplified.map((point) => ({ x: round(point.x - left), y: round(point.y - top) }))
  };
}

export function simplifyStroke(points: ReadonlyArray<Point>, tolerance = 0.75): Point[] {
  if (points.length <= 2) return points.map((point) => ({ x: point.x, y: point.y }));
  const kept = new Set([0, points.length - 1]);
  const pending: Array<[number, number]> = [[0, points.length - 1]];
  while (pending.length) {
    const [first, last] = pending.pop()!;
    let best = tolerance;
    let bestIndex = -1;
    for (let index = first + 1; index < last; index += 1) {
      const distance = pointToSegmentDistance(points[index], points[first], points[last]);
      if (distance > best) { best = distance; bestIndex = index; }
    }
    if (bestIndex >= 0) { kept.add(bestIndex); pending.push([first, bestIndex], [bestIndex, last]); }
  }
  return [...kept].sort((a, b) => a - b).map((index) => ({ x: points[index].x, y: points[index].y }));
}

/** 点とストロークの線分の距離で当たりを判定する。 */
export function strokeHitTest(stroke: StrokeLike, point: Point, tolerance: number): boolean {
  const scale = stroke.scale ?? 1;
  const absolute = stroke.points.map((item) => ({ x: item.x * scale + stroke.x, y: item.y * scale + stroke.y }));
  if (!absolute.length) return false;
  if (absolute.length === 1) return Math.hypot(point.x - absolute[0].x, point.y - absolute[0].y) <= tolerance;
  return absolute.slice(1).some((end, index) => pointToSegmentDistance(point, absolute[index], end) <= tolerance);
}

export function pointToSegmentDistance(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  const ratio = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
  return Math.hypot(point.x - (start.x + ratio * dx), point.y - (start.y + ratio * dy));
}

function round(value: number): number { return Math.round(value * 10) / 10; }
