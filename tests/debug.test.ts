import { describe, expect, it } from "vitest";
import { mergePanels, reconcileValues, setValue, setLinked, parseDebugValues, clampToSlider } from "../src/shared/debug.js";

describe("デバッグ値", () => {
  it("同名パネルと同ラベルをまとめる", () => {
    const merged = mergePanels(
      [{ name: "演出", controls: [{ type: "slider", label: "幅", min: 0, max: 100, step: 1, value: 10 }] }],
      [{ name: "演出", controls: [{ type: "slider", label: "幅", min: 10, max: 200, step: 5, value: 50, unit: "px" }] }]
    );
    expect(merged).toEqual([{ name: "演出", controls: [{ def: { type: "slider", label: "幅", min: 10, max: 200, step: 5, value: 50, unit: "px" }, panes: ["before", "after"] }] }]);
  });

  it("既定値変更を検知してクランプする", () => {
    const panels = [{ name: "演出", controls: [{ def: { type: "slider" as const, label: "幅", min: 10, max: 200, step: 5, value: 50, unit: "px" }, panes: ["before" as const, "after" as const] }] }];
    const changed = reconcileValues({ 演出: { 幅: { type: "slider", default: 30, linked: true, before: 300, after: 300, min: 0, max: 300, step: 1 } } }, panels);
    expect(changed.演出.幅).toMatchObject({ type: "slider", default: 50, before: 50, after: 50 });
    const clamped = reconcileValues({ 演出: { 幅: { type: "slider", default: 50, linked: false, before: 5, after: 300, min: 0, max: 300, step: 1 } } }, panels);
    expect(clamped.演出.幅).toMatchObject({ before: 10, after: 200 });
  });

  it("連動値と連動切替を更新する", () => {
    const values = reconcileValues({}, [{ name: "演出", controls: [{ def: { type: "slider", label: "幅", min: 0, max: 100, step: 1, value: 50 }, panes: ["before", "after"] }] }]);
    const linked = setValue(values, "演出", "幅", "before", 70);
    expect(linked.演出.幅).toMatchObject({ linked: true, before: 70, after: 70 });
    const unlinked = setLinked(linked, "演出", "幅", false);
    expect(unlinked.演出.幅).toMatchObject({ linked: false, before: 70, after: 70 });
    const after = setValue(unlinked, "演出", "幅", "after", 90);
    expect(after.演出.幅).toMatchObject({ before: 70, after: 90 });
    expect(setLinked(after, "演出", "幅", true).演出.幅).toMatchObject({ linked: true, before: 70, after: 70 });
  });

  it("不正な保存値を例外にする", () => {
    expect(() => parseDebugValues(null)).toThrow("デバッグ値の形式が正しくありません");
    expect(() => parseDebugValues({ 演出: { 幅: { type: "slider" } } })).toThrow("デバッグ値の形式が正しくありません");
  });

  it("スライダー値を範囲内にクランプする", () => {
    expect(clampToSlider({ type: "slider", label: "幅", min: 10, max: 20, step: 1, value: 15 }, 30)).toBe(20);
  });
});
