export interface CanvasRect { x: number; y: number; width: number; height: number }
export interface SnapGuide { axis: "x" | "y"; position: number }
export interface SnapResult { dx: number; dy: number; guides: SnapGuide[] }

/** 左・中央・右と上・中央・下の最も近い整列線に吸着させる。 */
export function snapCanvasRect(moving: CanvasRect, others: ReadonlyArray<CanvasRect>, threshold: number): SnapResult {
  const x = nearest(moving.x, moving.x + moving.width / 2, moving.x + moving.width, others.flatMap((rect) => [rect.x, rect.x + rect.width / 2, rect.x + rect.width]), threshold);
  const y = nearest(moving.y, moving.y + moving.height / 2, moving.y + moving.height, others.flatMap((rect) => [rect.y, rect.y + rect.height / 2, rect.y + rect.height]), threshold);
  return {
    dx: x?.delta ?? 0, dy: y?.delta ?? 0,
    guides: [...(x ? [{ axis: "x" as const, position: x.position }] : []), ...(y ? [{ axis: "y" as const, position: y.position }] : [])]
  };
}

function nearest(a: number, b: number, c: number, targets: number[], threshold: number): { delta: number; position: number } | undefined {
  let best: { delta: number; position: number } | undefined;
  for (const source of [a, b, c]) for (const target of targets) {
    const delta = target - source;
    if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, position: target };
  }
  return best;
}
