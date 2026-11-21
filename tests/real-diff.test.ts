import { describe, expect, it } from "vitest";
import { gridRegions } from "../src/shared/real-diff.js";

describe("gridRegions", () => {
  it("L 字型の隣接セルを 1 領域に連結する", () => {
    expect(gridRegions([true, true, false, true], 2, 2)).toMatchObject([{ x: 0, y: 0, width: 2, height: 2, cellCount: 3 }]);
  });
  it("離れたセルは別領域にする", () => {
    expect(gridRegions([true, false, false, true], 2, 2)).toHaveLength(2);
  });
  it("空のセルと不正サイズは空配列にする", () => {
    expect(gridRegions([], 2, 2)).toEqual([]);
    expect(gridRegions([true], 0, 1)).toEqual([]);
  });
  it("面積順で最大 10 領域に制限する", () => {
    const cells = Array.from({ length: 25 }, (_, index) => index % 2 === 0 && index !== 24);
    const result = gridRegions(cells, 5, 5);
    expect(result).toHaveLength(10);
    expect(result.every((region) => region.cellCount === 1)).toBe(true);
  });
});
