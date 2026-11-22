import {
  addObject, bringForward, bringToFront, findObject, removeObjects, sendBackward, sendToBack,
  setLocked, setVisible, type CanvasObject
} from "../../../shared/canvas-model.js";
import type { CanvasController } from "./canvas-controller.js";
import { isTyping, type CanvasTools } from "./canvas-tools.js";
import { extraKindOf, isExtraObject, newObjectId } from "./canvas-extra-objects.js";
import { showContextMenu, type MenuItem } from "./popup.js";

// メモ・参考画像の削除、複製、右クリックメニュー、キーボード。
export function installObjectActions(controller: CanvasController, tools: CanvasTools): void {
  function selectedExtras(): CanvasObject[] {
    return controller.state.objects.filter((object) => controller.selected.includes(object.id) && isExtraObject(object));
  }

  function duplicate(ids: ReadonlyArray<string>): void {
    let next = controller.state;
    const created: string[] = [];
    for (const id of ids) {
      const object = findObject(controller.state, id);
      const kind = extraKindOf(object);
      if (!object || !kind) continue;
      const copy = { ...object, id: newObjectId(kind), x: object.x + 24, y: object.y + 24 };
      next = addObject(next, copy);
      created.push(copy.id);
    }
    if (!created.length) return;
    controller.apply(next);
    controller.select(created);
  }

  function remove(ids: ReadonlyArray<string>): void {
    const extras = ids.filter((id) => isExtraObject(findObject(controller.state, id)));
    if (!extras.length) return;
    controller.apply(removeObjects(controller.state, extras));
    controller.select([]);
  }

  function menuItems(object: CanvasObject): MenuItem[] {
    const id = object.id;
    return [
      { label: "前面へ", key: "Ctrl+]", action: () => controller.apply(bringForward(controller.state, [id])) },
      { label: "背面へ", key: "Ctrl+[", action: () => controller.apply(sendBackward(controller.state, [id])) },
      { label: "最前面へ", key: "Ctrl+Shift+]", action: () => controller.apply(bringToFront(controller.state, [id])) },
      { label: "最背面へ", key: "Ctrl+Shift+[", action: () => controller.apply(sendToBack(controller.state, [id])) },
      { label: "複製", key: "Ctrl+D", action: () => duplicate([id]), separatorBefore: true },
      { label: "削除", key: "Delete", action: () => remove([id]) },
      { label: object.locked ? "ロックを解除" : "ロック", action: () => controller.apply(setLocked(controller.state, id, !object.locked)), separatorBefore: true },
      { label: "非表示", action: () => controller.apply(setVisible(controller.state, id, false)) }
    ];
  }

  tools.contextMenus.push((id, x, y) => {
    const object = findObject(controller.state, id);
    if (!object || !isExtraObject(object)) return false;
    showContextMenu(x, y, menuItems(object));
    return true;
  });

  document.addEventListener("keydown", (event) => {
    if (isTyping(event.target)) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() !== "d") return;
      const extras = selectedExtras();
      if (!extras.length) return;
      event.preventDefault();
      duplicate(extras.map((object) => object.id));
      return;
    }
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    const extras = selectedExtras();
    if (!extras.length) return;
    event.preventDefault();
    remove(extras.map((object) => object.id));
  });
}
