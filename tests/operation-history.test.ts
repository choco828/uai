import { describe, expect, it } from "vitest";
import { createOperationHistory, discardLatestOperation, pushOperation, redoOperation, undoOperation } from "../src/shared/operation-history.js";

describe("操作履歴", () => {
  it("キャンバス操作と編集を時系列で戻し、やり直し側に積む", () => {
    const initial = createOperationHistory();
    const afterCanvas = pushOperation(initial, { kind: "canvas" });
    const afterEdit = pushOperation(afterCanvas, {
      kind: "edit", id: "ins-1", target: { kind: "pane", pane: "after" },
      body: { comment: "", pane: "after", screen: "home.html", device: "pixel8", rect: [0, 0, 1, 1], elements: [], edit: { kind: "offset", id: "hero", dx: 4, dy: 0 } }
    });
    expect(afterEdit.past.map((item) => item.kind)).toEqual(["canvas", "edit"]);
    const undone = undoOperation(afterEdit);
    expect(undone.past.map((item) => item.kind)).toEqual(["canvas"]);
    expect(undone.future.map((item) => item.kind)).toEqual(["edit"]);
    expect(redoOperation(undone).past.map((item) => item.kind)).toEqual(["canvas", "edit"]);
  });

  it("新しい操作で redo を消し、消えた指示を履歴から外す", () => {
    const history = pushOperation(undoOperation(pushOperation(createOperationHistory(), { kind: "canvas" })), { kind: "canvas" });
    expect(history.future).toEqual([]);
    expect(discardLatestOperation(history).past).toHaveLength(0);
  });
});
