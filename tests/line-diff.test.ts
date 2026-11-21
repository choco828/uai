import { describe, expect, it } from "vitest";
import { LARGE_FILE_NOTICE, lineDiff } from "../src/core/porting/line-diff.js";

describe("lineDiff", () => {
  it("行の追加・削除・変更を unified diff で示す", () => {
    expect(lineDiff("a\nb", "a\nb\nc")).toContain("+c");
    expect(lineDiff("a\nb\nc", "a\nc")).toContain("-b");
    expect(lineDiff("before", "after")).toMatch(/-before[\s\S]*\+after/);
  });
  it("変更前後 2 行の文脈を含める", () => {
    const source = Array.from({ length: 9 }, (_, index) => `line-${index}`).join("\n");
    const changed = source.replace("line-4", "changed");
    const diff = lineDiff(source, changed);
    expect(diff).toContain(" line-2"); expect(diff).toContain(" line-3");
    expect(diff).toContain(" line-5"); expect(diff).toContain(" line-6");
    expect(diff).not.toContain("line-0");
  });
  it("同一内容では差分を出さず、大きいファイルでは省略する", () => {
    expect(lineDiff("same\n", "same\n")).toBe("");
    expect(lineDiff("a\n".repeat(3001), "b\n".repeat(3001))).toBe(LARGE_FILE_NOTICE);
  });
});
