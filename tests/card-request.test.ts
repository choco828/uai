import { describe, expect, it } from "vitest";
import { buildCardRequestText } from "../src/shared/card-request.js";

describe("buildCardRequestText", () => {
  it("案の依頼文を作る", () => {
    expect(buildCardRequestText("hpbar", "A")).toContain("案 A");
  });
  it("原案とカード指示件数を含める", () => {
    expect(buildCardRequestText("hpbar", "original", 2)).toContain("カードの指示(2 件)も反映してください。");
  });
});
