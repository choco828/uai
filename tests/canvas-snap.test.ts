import { describe, expect, it } from "vitest";
import { snapCanvasRect } from "../src/shared/canvas-snap.js";
import { canvasRectToIframe } from "../src/shared/canvas-selection.js";

describe("キャンバスのスナップ", () => {
  it("左端・中央・右端を整列する", () => {
    // 左端どうし(+3)より中央どうし(20→18、-2)のほうが近い
    expect(snapCanvasRect({ x: 10, y: 0, width: 20, height: 10 }, [{ x: 13, y: 0, width: 10, height: 10 }], 6)).toMatchObject({ dx: -2, guides: [{ axis: "x", position: 18 }, { axis: "y", position: 0 }] });
    expect(snapCanvasRect({ x: 10, y: 0, width: 20, height: 10 }, [{ x: 13, y: 100, width: 40, height: 10 }], 6)).toMatchObject({ dx: 3, dy: 0, guides: [{ axis: "x", position: 13 }] });
    expect(snapCanvasRect({ x: 10, y: 0, width: 20, height: 10 }, [{ x: 13, y: 0, width: 14, height: 10 }], 6).dx).toBe(0);
    expect(snapCanvasRect({ x: 10, y: 0, width: 20, height: 10 }, [{ x: 34, y: 0, width: 0, height: 10 }], 6).dx).toBe(4);
    expect(snapCanvasRect({ x: 0, y: 10, width: 10, height: 20 }, [{ x: 0, y: 13, width: 10, height: 10 }], 6).dy).toBe(-2);
    expect(snapCanvasRect({ x: 0, y: 10, width: 10, height: 20 }, [{ x: 100, y: 13, width: 10, height: 40 }], 6).dy).toBe(3);
    expect(snapCanvasRect({ x: 0, y: 10, width: 10, height: 20 }, [{ x: 0, y: 13, width: 10, height: 14 }], 6).dy).toBe(0);
    expect(snapCanvasRect({ x: 0, y: 10, width: 10, height: 20 }, [{ x: 0, y: 34, width: 10, height: 0 }], 6).dy).toBe(4);
  });
  it("しきい値の外は吸着せず、複数候補なら最も近い方を選ぶ", () => {
    expect(snapCanvasRect({ x: 0, y: 0, width: 10, height: 10 }, [{ x: 20, y: 20, width: 10, height: 10 }], 6).dx).toBe(0);
    expect(snapCanvasRect({ x: 0, y: 0, width: 10, height: 10 }, [{ x: 2, y: 50, width: 0, height: 10 }, { x: 4, y: 50, width: 0, height: 10 }], 6).dx).toBe(-1);
  });
});

describe("範囲の iframe 座標", () => {
  it("枠・見出し・窓倍率を反映して変換する", () => {
    expect(canvasRectToIframe({ x: 120, y: 90, width: 80, height: 40 }, { x: 100, y: 50, scale: 2 }, 1, 36)).toEqual([9, -17, 40, 20]);
  });
});
