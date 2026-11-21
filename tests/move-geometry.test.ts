import { describe, expect, it } from "vitest";
import { findGuides, flexDirectionOf, insertionIndex } from "../src/shared/move-geometry.js";
import { resolveDropTarget } from "../src/shared/move-geometry.js";

describe("移動ジオメトリ", () => {
  it("行と列の挿入位置を求める", () => {
    expect(insertionIndex([[0, 0, 40, 20], [50, 0, 40, 20]], [45, 0], "row")).toBe(1);
    expect(insertionIndex([[0, 0, 20, 40], [0, 50, 20, 40]], [0, 45], "column")).toBe(1);
  });

  it("端と中央のガイドで吸着する", () => {
    const result = findGuides([6, 6, 20, 20], [0, 0, 100, 100], [], 6);
    expect(result.vertical.length + result.horizontal.length).toBeGreaterThan(0);
  });

  it("flex方向を解決し、それ以外は列にする", () => {
    expect(flexDirectionOf("flex", "row")).toBe("row");
    expect(flexDirectionOf("block", "row")).toBe("column");
  });

  it("兄弟は並べ替え、子を持てない要素は親から判定する", () => {
    expect(resolveDropTarget({ candidateId: "home.settings-link", candidateTag: "button", candidateParentId: "home.screen", originalParentId: "home.screen" }))
      .toEqual({ kind: "reorder", parentId: "home.screen" });
  });

  it("元の親は並べ替え、それ以外は付け替えになる", () => {
    expect(resolveDropTarget({ candidateId: "home.screen", candidateTag: "main", candidateParentId: null, originalParentId: "home.screen" }))
      .toEqual({ kind: "reorder", parentId: "home.screen" });
    expect(resolveDropTarget({ candidateId: "home.box", candidateTag: "div", candidateParentId: "home.screen", originalParentId: "home.screen" }))
      .toEqual({ kind: "reparent", parentId: "home.box" });
  });
});
