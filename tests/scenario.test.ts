import { describe, expect, it } from "vitest";
import { parseScenario, recordToSteps, stringifyScenario, type RecordEvent } from "../src/shared/scenario.js";

describe("評価シナリオ", () => {
  it("有効な YAML を読み、capture がなければ末尾に追加する", () => {
    const scenario = parseScenario("name: home-panel\nstart: index.html\nsteps:\n  - click: home.open\n");
    expect(scenario.steps).toEqual([{ click: "home.open" }, { capture: "end" }]);
    expect(parseScenario(stringifyScenario(scenario))).toEqual(scenario);
  });

  it("不正な step の位置を日本語で示す", () => {
    expect(() => parseScenario("name: home\nsteps:\n  - click: home.ok\n  - wat: 1\n")).toThrow("2 番目のステップ");
    expect(() => parseScenario("name: Bad Name\nsteps: []")).toThrow("名前は小文字英数字");
    expect(() => parseScenario("name: home\nsteps:\n  - wait: 6000")).toThrow("1 番目のステップ");
    expect(() => parseScenario("name: home\nsteps: [")).toThrow("YAML");
  });

  it("記録を wait 付きの steps にし、連続 input と ID の無いイベントを処理する", () => {
    const events: RecordEvent[] = [
      { kind: "click", id: "home.open", t: 100 },
      { kind: "input", id: "profile.name", value: "a", t: 600 },
      { kind: "input", id: "profile.name", value: "abc", t: 700 },
      { kind: "click", t: 900 },
      { kind: "change", id: "prefs.notify", checked: true, t: 3400 },
      { kind: "keydown", id: "prefs.notify", key: "Enter", t: 3500 },
      { kind: "capture", name: "final", t: 3510 },
      { kind: "navigated", path: "settings.html", t: 3520 }
    ];
    expect(recordToSteps(events)).toEqual([
      { click: "home.open" }, { wait: 500 }, { input: { id: "profile.name", value: "abc" } },
      { wait: 2000 }, { check: { id: "prefs.notify", checked: true } },
      { key: "Enter" }, { capture: "final" }, { navigate: "settings.html" }
    ]);
  });

  it("wait の上限を 2 秒に抑える", () => {
    expect(recordToSteps([
      { kind: "click", id: "a", t: 0 },
      { kind: "click", id: "b", t: 10_000 }
    ])).toEqual([{ click: "a" }, { wait: 2000 }, { click: "b" }]);
  });
});
