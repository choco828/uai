import { describe, expect, it } from "vitest";
import {
  addObject, bringForward, bringToFront, commit, createHistory, defaultCanvas, findObject, fitAll,
  HISTORY_LIMIT, moveObjects, panCamera, parseCanvas, redo, removeObjects, reorder, replacePresent,
  resetZoom, sendBackward, sendToBack, setCamera, setDevice, setLocked, setPosition, setScale,
  setVisible, setTrial, toCanvas, toScreen, undo, zoomAt, type CanvasObject, type CanvasState
} from "../src/shared/canvas-model.js";

const devices = [{ id: "pixel8", width: 412 }, { id: "game", width: 640 }];

function box(id: string, x = 0, y = 0): CanvasObject {
  return { id, kind: "box", x, y, scale: 1, device: "", visible: true, locked: false };
}

function stateOf(...ids: string[]): CanvasState {
  return { objects: ids.map((id) => box(id)), camera: { x: 0, y: 0, zoom: 1 } };
}

const order = (state: CanvasState) => state.objects.map((object) => object.id);

describe("初期配置", () => {
  it("変更前を左、変更後をその右に並べる", () => {
    const state = defaultCanvas("pixel8", devices);
    expect(order(state)).toEqual(["before", "after"]);
    expect(findObject(state, "after")?.x).toBe(412 + 48);
    expect(defaultCanvas("unknown", []).objects[1].x).toBe(400 + 48);
  });
});

describe("オブジェクトの更新", () => {
  it("移動は不変で、ロックされたものは動かない", () => {
    const base = setLocked(stateOf("a", "b"), "b", true);
    const moved = moveObjects(base, ["a", "b"], 5, -5);
    expect(base.objects[0].x).toBe(0);
    expect(moved.objects.map((object) => [object.x, object.y])).toEqual([[5, -5], [0, 0]]);
    expect(setPosition(base, "a", 9, 8).objects[0]).toMatchObject({ x: 9, y: 8 });
    expect(setPosition(base, "b", 9, 8).objects[1]).toMatchObject({ x: 0, y: 0 });
  });
  it("倍率は 0.1〜4 に丸め、端末・表示・ロックを変える", () => {
    expect(setScale(stateOf("a"), "a", 10).objects[0].scale).toBe(4);
    expect(setScale(stateOf("a"), "a", 0).objects[0].scale).toBe(0.1);
    expect(setDevice(stateOf("a"), "a", "game").objects[0].device).toBe("game");
    expect(setVisible(stateOf("a"), "a", false).objects[0].visible).toBe(false);
  });
  it("追加と削除。同じ ID の追加は例外", () => {
    const state = addObject(stateOf("a"), box("b"));
    expect(order(state)).toEqual(["a", "b"]);
    expect(() => addObject(state, box("a"))).toThrow("同じ ID");
    expect(order(removeObjects(state, ["a"]))).toEqual(["b"]);
  });
});

describe("重なり順", () => {
  it("1 つ前へ・後ろへ", () => {
    const state = stateOf("a", "b", "c");
    expect(order(bringForward(state, ["a"]))).toEqual(["b", "a", "c"]);
    expect(order(bringForward(state, ["c"]))).toEqual(["a", "b", "c"]);
    expect(order(sendBackward(state, ["c"]))).toEqual(["a", "c", "b"]);
    expect(order(sendBackward(state, ["a"]))).toEqual(["a", "b", "c"]);
    expect(order(bringForward(state, ["a", "b"]))).toEqual(["c", "a", "b"]);
  });
  it("最前面・最背面と並べ替え", () => {
    const state = stateOf("a", "b", "c");
    expect(order(bringToFront(state, ["a"]))).toEqual(["b", "c", "a"]);
    expect(order(sendToBack(state, ["c"]))).toEqual(["c", "a", "b"]);
    expect(order(reorder(state, "a", 2))).toEqual(["b", "c", "a"]);
    expect(order(reorder(state, "c", -5))).toEqual(["c", "a", "b"]);
    expect(reorder(state, "zz", 0)).toBe(state);
  });
});

describe("カメラ", () => {
  it("座標の変換は往復で元に戻る", () => {
    const camera = { x: 5, y: 10, zoom: 2 };
    expect(toScreen(camera, { x: 15, y: 20 })).toEqual({ x: 35, y: 50 });
    expect(toCanvas(camera, { x: 35, y: 50 })).toEqual({ x: 15, y: 20 });
  });
  it("ズームしても指した点の下のキャンバス座標は動かない", () => {
    const camera = { x: 30, y: -20, zoom: 0.5 };
    const point = { x: 200, y: 120 };
    const before = toCanvas(camera, point);
    const zoomed = zoomAt(camera, 3, point);
    expect(zoomed.zoom).toBe(1.5);
    const after = toCanvas(zoomed, point);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(zoomAt(camera, 1000, point).zoom).toBe(8);
  });
  it("パン、100% に戻す、カメラの差し替え", () => {
    expect(panCamera({ x: 1, y: 2, zoom: 3 }, 4, 5)).toEqual({ x: 5, y: 7, zoom: 3 });
    const reset = resetZoom({ x: 10, y: 10, zoom: 2 }, { x: 100, y: 100 });
    expect(reset.zoom).toBe(1);
    expect(toCanvas(reset, { x: 100, y: 100 })).toEqual(toCanvas({ x: 10, y: 10, zoom: 2 }, { x: 100, y: 100 }));
    expect(setCamera(stateOf("a"), { x: 1, y: 1, zoom: 1 }).camera.x).toBe(1);
  });
  it("全体表示は表示中のものだけを収め、100% を超えない", () => {
    const state = setVisible({ objects: [box("a", 0, 0), box("b", 1000, 0), box("hidden", 9000, 9000)], camera: { x: 0, y: 0, zoom: 1 } }, "hidden", false);
    const camera = fitAll(state, { width: 600, height: 400 }, () => ({ width: 100, height: 100 }), 50);
    const left = toScreen(camera, { x: 0, y: 0 });
    const right = toScreen(camera, { x: 1100, y: 100 });
    expect(left.x).toBeCloseTo(50);
    expect(right.x).toBeCloseTo(550);
    expect(fitAll(stateOf("a"), { width: 5000, height: 5000 }, () => ({ width: 10, height: 10 })).zoom).toBe(1);
    expect(fitAll(setVisible(stateOf("a"), "a", false), { width: 10, height: 10 }, () => ({ width: 1, height: 1 }))).toEqual({ x: 0, y: 0, zoom: 1 });
  });
});

describe("保存内容の検証", () => {
  it("知らない kind と追加の項目を残し、足りない項目を補う", () => {
    const parsed = parseCanvas({ objects: [{ id: "a", kind: "future", x: 1, y: 2, custom: 3 }] });
    expect(parsed.objects[0]).toMatchObject({ kind: "future", custom: 3, scale: 1, visible: true, locked: false });
    expect(parsed.camera).toEqual({ x: 0, y: 0, zoom: 1 });
  });
  it("不正な内容は例外", () => {
    expect(() => parseCanvas(null)).toThrow("状態");
    expect(() => parseCanvas({ objects: {} })).toThrow("一覧");
    expect(() => parseCanvas({ objects: [{ id: "a", x: 1, y: 1 }] })).toThrow("id、kind、x、y");
    expect(() => parseCanvas({ objects: [box("a"), box("a")] })).toThrow("同じ ID");
    expect(() => parseCanvas({ objects: [], camera: { x: 1 } })).toThrow("カメラ");
  });
});

describe("案の試し", () => {
  it("trialsを検査して追加・削除する", () => {
    const base = defaultCanvas("pixel8", devices);
    expect(base.trials).toEqual({});
    const tried = setTrial(base, "hpbar", "B");
    expect(tried.trials).toEqual({ hpbar: "B" });
    expect(setTrial(tried, "hpbar", null).trials).toEqual({});
    expect(parseCanvas({ objects: [], trials: { hpbar: "B", bad: "a" } }).trials).toEqual({ hpbar: "B" });
  });
});

describe("元に戻す", () => {
  it("commit / undo / redo と、積まない差し替え", () => {
    const first = stateOf("a");
    const second = moveObjects(first, ["a"], 1, 0);
    let history = commit(createHistory(first), second);
    expect(commit(history, history.present)).toBe(history);
    history = undo(history);
    expect(history.present).toBe(first);
    expect(undo(history)).toBe(history);
    history = redo(history);
    expect(history.present).toBe(second);
    expect(redo(history)).toBe(history);
    const replaced = replacePresent(history, first);
    expect(replaced.past).toEqual(history.past);
  });
  it("履歴は上限で古いものから捨てる", () => {
    let history = createHistory(stateOf("a"));
    for (let index = 0; index < HISTORY_LIMIT + 10; index += 1) history = commit(history, moveObjects(history.present, ["a"], 1, 0));
    expect(history.past).toHaveLength(HISTORY_LIMIT);
  });
});
