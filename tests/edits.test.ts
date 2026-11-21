import { describe, expect, it } from "vitest";
import { describeEdit, mergeEdits, snapToGrid } from "../src/shared/edits.js";

describe("仮の変更", () => {
  it("全種類を日本語で要約する", () => {
    expect(describeEdit({ kind: "bucket", scope: "element", id: "header.title", property: "background-color", from: "rgb(0, 0, 0)", to: "#ff0000" })).toContain("header.title の背景色");
    expect(describeEdit({ kind: "bucket", scope: "token", token: "--primary", property: "color", from: "rgb(0, 0, 0)", to: "#ff0000" })).toContain("トークン --primary");
    expect(describeEdit({ kind: "reorder", id: "home.panel-button", parentId: "home.panel", fromIndex: 1, toIndex: 0 })).toContain("2 番目 → 1 番目");
    expect(describeEdit({ kind: "offset", id: "home.panel", dx: 8, dy: -4 })).toContain("右に 8px");
    expect(describeEdit({ kind: "reparent", id: "home.panel", fromParentId: "home", toParentId: "settings.list", index: 2 })).toContain("settings.list の 3 番目");
  });

  it("同じ対象の変更を後勝ちでまとめる", () => {
    const first = { kind: "bucket" as const, scope: "element" as const, id: "a", property: "background-color" as const, from: "#fff", to: "#111" };
    const next = { ...first, to: "#222" };
    expect(mergeEdits([first], next)).toEqual([next]);
  });

  it("4pxグリッドに吸着する", () => {
    expect(snapToGrid(10)).toBe(12);
    expect(snapToGrid(6)).toBe(8);
    expect(snapToGrid(10, 8)).toBe(8);
  });
});
