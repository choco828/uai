import { describe, expect, it } from "vitest";
import { summarize } from "../src/core/evaluation/summary.js";
import type { Report } from "../src/core/evaluation/types.js";

const emptyDiff = {
  added: [], removed: [], styleChanges: [], boxChanges: [], textChanges: [], newIssues: [], resolvedIssues: [], animationChanges: [], changedRegion: null
};

function sample(): Report {
  return {
    id: "20261122-120000-home", scenario: "home", createdAt: "2026-11-22T03:00:00.000Z", device: "pixel8", level: 0, timedOut: false,
    missing: [{ step: 2, pane: "before", id: "missing.button" }],
    captures: [{
      name: "open", before: { elements: [], issues: [], animations: [], viewport: { width: 400, height: 800 } },
      after: { elements: [], issues: [], animations: [], viewport: { width: 400, height: 800 } },
      diff: { ...emptyDiff, newIssues: Array.from({ length: 8 }, (_, index) => ({ kind: "contrast", id: `item-${index}`, detail: "問題があります" })), resolvedIssues: [{ kind: "tapTarget", id: "old", detail: "解消" }], styleChanges: [{ id: "button", property: "color", from: "black", to: "white" }] },
      images: { before: "open-before.png", after: "open-after.png" }
    }]
  };
}

describe("評価要約", () => {
  it("短い予算で優先順に出し、残り件数を案内する", () => {
    const text = summarize(sample(), 100);
    expect(text).toContain("scenario: home");
    expect(text).toContain("missing:");
    expect(text).toContain("newIssues:");
    expect(text).toContain("…ほか");
    expect(text).not.toContain("resolvedIssues:");
  });

  it("十分な予算では問題、解消、変更と段階 1 の案内を含める", () => {
    const report = sample(); report.level = 1;
    const text = summarize(report, 10000);
    expect(text).toContain("resolvedIssues:");
    expect(text).toContain("changes:");
    expect(text).toContain("段階 1");
    expect(text).not.toContain("…ほか");
  });
});
