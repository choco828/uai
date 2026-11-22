import { describe, expect, it } from "vitest";
import { prepareStroke, simplifyStroke, strokeHitTest } from "../src/shared/stroke.js";

describe("ストローク", () => {
  it("RDP で誤差の小さい点を間引く", () => {
    expect(simplifyStroke([{ x: 0, y: 0 }, { x: 1, y: 0.2 }, { x: 2, y: 0 }])).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }]);
  });
  it("外接矩形を作り、小数第 1 位に丸めた相対点を保存する", () => {
    expect(prepareStroke([{ x: 1.24, y: 2.26 }, { x: 5.26, y: 6.24 }])).toEqual({
      x: 1.2, y: 2.3, width: 4.1, height: 3.9, points: [{ x: 0, y: 0 }, { x: 4.1, y: 3.9 }]
    });
  });
  it("線分上と点の近くを当たり、離れた点は当たらない", () => {
    const stroke = { x: 10, y: 10, size: 4, points: [{ x: 0, y: 0 }, { x: 20, y: 0 }] };
    expect(strokeHitTest(stroke, { x: 20, y: 11 }, 2)).toBe(true);
    expect(strokeHitTest(stroke, { x: 20, y: 13 }, 2)).toBe(false);
  });
});
