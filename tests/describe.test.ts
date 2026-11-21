import { describe, it, expect } from "vitest";
import { filterStyles, tokenize, pickElements, normalizeRect, isClick } from "../src/shared/describe.js";

describe("要素情報の純粋ロジック", () => {
  it("既定値と0だけのスタイルを除く", () => {
    const result = filterStyles({
      display: "block", width: "100px", height: "20px", margin: "0px",
      opacity: "1", color: "rgb(1, 2, 3)", overflow: "visible"
    }, "div");
    expect(result).toEqual({ width: "100px", height: "20px", color: "rgb(1, 2, 3)" });
  });
  it("タグ別のinline/inline-block表示を除く", () => {
    expect(filterStyles({ display: "inline" }, "span")).toEqual({});
    expect(filterStyles({ display: "inline-block" }, "button")).toEqual({});
  });
  it("変数を一致順で置換する", () => {
    expect(tokenize({ color: "rgb(1, 2, 3)", width: "10px" }, {
      "--a": "rgb(1, 2, 3)", "--b": "rgb(1, 2, 3)"
    })).toEqual({ color: "var(--a)", width: "10px" });
  });
  it("矩形内の要素を浅い順と上限で返す", () => {
    const candidates = [
      { info: { tag: "div", box: [1, 1, 2, 2] as [number, number, number, number], style: {}, id: "deep" }, depth: 4 },
      { info: { tag: "div", box: [0, 0, 5, 5] as [number, number, number, number], style: {}, id: "shallow" }, depth: 1 }
    ];
    expect(pickElements(candidates, [0, 0, 10, 10], 1)[0].id).toBe("shallow");
  });
  it("交差がある最小要素か空配列を返す", () => {
    const large = { info: { tag: "div", box: [0, 0, 20, 20] as [number, number, number, number], style: {}, id: "large" }, depth: 2 };
    const small = { info: { tag: "button", box: [5, 5, 2, 2] as [number, number, number, number], style: {}, id: "small" }, depth: 3 };
    expect(pickElements([large, small], [6, 6, 2, 2])[0].id).toBe("small");
    expect(pickElements([large], [100, 100, 2, 2])).toEqual([]);
  });
  it("矩形正規化とクリック判定を行う", () => {
    expect(normalizeRect(10.4, 20.6, 5.2, 12.1)).toEqual([5, 12, 5, 9]);
    expect(isClick([0, 0, 3, 3])).toBe(true);
    expect(isClick([0, 0, 4, 4])).toBe(false);
  });
  it("アニメーション・透明色・四方向0を除く", () => {
    expect(filterStyles({
      "background-color": "rgba(0, 0, 0, 0)", padding: "0px 0px 0px 0px",
      transition: "all 0s ease 0s", animation: "none 0s ease 0s 1 normal none running",
      "font-weight": "400", "text-align": "start"
    }, "p")).toEqual({});
  });
});
