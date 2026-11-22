import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW, MAX_SCALE, MIN_SCALE, fitScale, layoutView, panView, wheelFactor, zoomView } from "../src/shared/view.js";

const viewport = { width: 832, height: 632 };
const device = { width: 400, height: 800 };

describe("fitScale", () => {
  it("余白 16px ずつを残して収まる倍率にする", () => {
    expect(fitScale(viewport, device)).toBeCloseTo(600 / 800);
  });

  it("等倍より大きくはしない", () => {
    expect(fitScale({ width: 2000, height: 2000 }, device)).toBe(1);
  });

  it("極端に狭くても下限を守る", () => {
    expect(fitScale({ width: 10, height: 10 }, device)).toBe(MIN_SCALE);
  });
});

describe("layoutView", () => {
  it("初期状態では中央に置く", () => {
    const layout = layoutView(viewport, device, DEFAULT_VIEW);
    expect(layout.scale).toBeCloseTo(0.75);
    expect(layout.x).toBeCloseTo((832 - 300) / 2);
    expect(layout.y).toBeCloseTo((632 - 600) / 2);
  });

  it("ずらした分だけ位置が動く", () => {
    const layout = layoutView(viewport, device, { zoom: 1, panX: 10, panY: -20 });
    expect(layout.x).toBeCloseTo(266 + 10);
    expect(layout.y).toBeCloseTo(16 - 20);
  });

  it("倍率は上限で止まる", () => {
    expect(layoutView(viewport, device, { zoom: 100, panX: 0, panY: 0 }).scale).toBe(MAX_SCALE);
  });
});

describe("zoomView", () => {
  it("指定した点の下にある画面上の位置を動かさずに拡大する", () => {
    const anchor = { x: 300, y: 200 };
    const before = layoutView(viewport, device, DEFAULT_VIEW);
    const point = { x: (anchor.x - before.x) / before.scale, y: (anchor.y - before.y) / before.scale };
    const next = zoomView(viewport, device, DEFAULT_VIEW, 2, anchor);
    const after = layoutView(viewport, device, next);
    expect(after.scale).toBeCloseTo(before.scale * 2);
    expect(after.x + point.x * after.scale).toBeCloseTo(anchor.x);
    expect(after.y + point.y * after.scale).toBeCloseTo(anchor.y);
  });

  it("上限を超える拡大では状態を変えない位置関係を保つ", () => {
    const view = { zoom: MAX_SCALE / 0.75, panX: 0, panY: 0 };
    const next = zoomView(viewport, device, view, 2, { x: 100, y: 100 });
    expect(layoutView(viewport, device, next).scale).toBe(MAX_SCALE);
    expect(next.panX).toBeCloseTo(0);
    expect(next.panY).toBeCloseTo(0);
  });

  it("元の状態を書き換えない", () => {
    const view = { zoom: 1, panX: 0, panY: 0 };
    zoomView(viewport, device, view, 2, { x: 0, y: 0 });
    expect(view).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });
});

describe("panView", () => {
  it("移動量を足した新しい状態を返す", () => {
    expect(panView({ zoom: 2, panX: 5, panY: 5 }, 10, -3)).toEqual({ zoom: 2, panX: 15, panY: 2 });
  });
});

describe("wheelFactor", () => {
  it("下に回すと縮小、上に回すと拡大する", () => {
    expect(wheelFactor(100, 0)).toBeLessThan(1);
    expect(wheelFactor(-100, 0)).toBeGreaterThan(1);
  });

  it("行単位のホイールはピクセルに換算する", () => {
    expect(wheelFactor(3, 1)).toBeCloseTo(wheelFactor(48, 0));
  });

  it("1 回の変化を大きくしすぎない", () => {
    expect(wheelFactor(-10000, 0)).toBeLessThanOrEqual(2);
    expect(wheelFactor(10000, 0)).toBeGreaterThanOrEqual(0.5);
  });
});
