import { describe, expect, it } from "vitest";
import { contrastRatio, diffStates, overlapRatio, parseColor, type CollectedState } from "../src/shared/eval-diff.js";

function state(elements: CollectedState["elements"] = [], issues: CollectedState["issues"] = [], animations: CollectedState["animations"] = []): CollectedState {
  return { elements, issues, animations, viewport: { width: 400, height: 800 } };
}

function element(id: string, box: [number, number, number, number], style: Record<string, string> = {}, text?: string) {
  return { id, tag: "button", box, style, text, visible: true };
}

describe("評価差分", () => {
  it("RGB/RGBA と 16 進カラーを解釈する", () => {
    expect(parseColor("rgb(20, 30, 40)")).toEqual({ r: 20, g: 30, b: 40, a: 1 });
    expect(parseColor("rgba(10, 20, 30, .5)")?.a).toBe(0.5);
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("#11223380")?.a).toBeCloseTo(0.502);
    expect(parseColor("rgb(100% 0% 0%)")?.r).toBe(255);
    expect(parseColor("transparent")).toBeNull();
  });

  it("WCAG コントラスト比と交差率を計算する", () => {
    expect(contrastRatio("#000", "#fff")).toBe(21);
    expect(contrastRatio("rgb(40,40,40)", "rgb(40,40,40)")).toBe(1);
    expect(overlapRatio([0, 0, 10, 10], [5, 5, 10, 10])).toBe(0.25);
    expect(overlapRatio([0, 0, 0, 10], [1, 1, 5, 5])).toBe(0);
  });

  it("全種類の capture 変更と changedRegion を返す", () => {
    const before = state(
      [element("same", [10, 20, 40, 30], { color: "black" }, "old"), element("gone", [300, 700, 20, 20])],
      [{ kind: "tapTarget", id: "same", detail: "small" }, { kind: "contrast", id: "gone", detail: "low" }],
      [{ id: "same", property: "opacity", duration: 100, easing: "linear" }]
    );
    const after = state(
      [element("same", [15, 25, 60, 35], { color: "white", width: "60px" }, "new"), element("added", [80, 100, 20, 20])],
      [{ kind: "overflow", id: "same", detail: "cut" }],
      [{ id: "same", property: "opacity", duration: 200, easing: "ease" }, { id: "added", property: "transform", duration: 50, easing: "linear" }]
    );
    const diff = diffStates(before, after);
    expect(diff.added.map((item) => item.id)).toEqual(["added"]);
    expect(diff.removed.map((item) => item.id)).toEqual(["gone"]);
    expect(diff.styleChanges).toHaveLength(2);
    expect(diff.boxChanges).toHaveLength(1);
    expect(diff.textChanges).toHaveLength(1);
    expect(diff.newIssues.map((item) => item.kind)).toEqual(["overflow"]);
    expect(diff.resolvedIssues.map((item) => item.kind)).toEqual(["tapTarget", "contrast"]);
    expect(diff.animationChanges).toHaveLength(2);
    expect(diff.changedRegion).toEqual([0, 9, 336, 727]);
  });

  it("1px 以内の箱の差は無視し、変化が無ければ region を null にする", () => {
    const first = state([element("steady", [10, 10, 20, 20], { color: "red" })], [], [{ id: "steady", property: "opacity", duration: 10, easing: "linear" }]);
    const second = state([element("steady", [11, 10, 20, 20], { color: "red" })], [], [{ id: "steady", property: "opacity", duration: 10, easing: "linear" }]);
    expect(diffStates(first, second)).toMatchObject({ boxChanges: [], changedRegion: null, animationChanges: [] });
  });
});
