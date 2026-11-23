import {
  bringForward, bringToFront, findObject, moveObjects, panCamera, sendBackward, sendToBack, setPosition,
  setScale, toCanvas, zoomAt, MAX_SCALE, MIN_SCALE, type CanvasState, type Point
} from "../../../shared/canvas-model.js";
import { wheelFactor } from "../../../shared/view.js";
import type { PaneName } from "../../../shared/protocol.js";
import type { CanvasController } from "./canvas-controller.js";

const DRAG_THRESHOLD_PX = 3;
const MIDDLE_BUTTON = 1;
export type LayerAction = "forward" | "backward" | "front" | "back";

export interface InputHooks {
  /** 範囲指定・バケツ・移動のツールが選ばれているか */
  isToolActive(): boolean;
  enterWindow(id: string): void;
  exitWindow(): void;
  fitAll(): void;
  resetZoom(): void;
  openContextMenu(id: string, x: number, y: number): void;
  /** キャンバスのツール(ペンなど)が pointerdown を処理したら true */
  toolPointerDown(event: PointerEvent, stage: HTMLElement): boolean;
  moveAdjustment?(start: CanvasState, ids: string[], dx: number, dy: number, alt: boolean): { dx: number; dy: number };
  clearMoveGuides?(): void;
}

type Gesture =
  | { kind: "pan"; last: Point }
  | { kind: "move"; start: CanvasState; origin: Point; ids: string[]; moved: boolean; pointerId: number }
  | { kind: "resize"; start: CanvasState; id: string; anchor: Point; corner: Point; startDistance: number };

export function stagePoint(event: { clientX: number; clientY: number }): Point {
  const rect = document.querySelector<HTMLElement>("#stage")?.getBoundingClientRect();
  return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
}

export function applyLayerAction(controller: CanvasController, action: LayerAction): void {
  const ids = [...controller.selected];
  if (!ids.length) return;
  const fn = { forward: bringForward, backward: sendBackward, front: bringToFront, back: sendToBack }[action];
  controller.apply(fn(controller.state, ids));
}

// キャンバスのマウスとキーボードの操作。
export class CanvasInput {
  private gesture: Gesture | null = null;
  private spaceDown = false;

  constructor(private readonly controller: CanvasController, private readonly hooks: InputHooks) {}

  install(): void {
    const stage = document.querySelector<HTMLElement>("#stage");
    if (!stage) throw new Error("キャンバスの領域が見つかりません");
    stage.addEventListener("pointerdown", (event) => this.onPointerDown(event, stage));
    stage.addEventListener("pointermove", (event) => this.onPointerMove(event));
    stage.addEventListener("pointerup", (event) => this.onPointerUp(event, stage));
    stage.addEventListener("pointercancel", (event) => this.onPointerUp(event, stage));
    stage.addEventListener("dblclick", (event) => this.onDoubleClick(event));
    stage.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
    stage.addEventListener("contextmenu", (event) => this.onContextMenu(event));
    stage.addEventListener("mousedown", (event) => { if (event.button === MIDDLE_BUTTON) event.preventDefault(); });
    // 窓の中のツールの Esc(ツールを戻す)より先に判定したいので、捕捉段階で受ける
    window.addEventListener("keydown", (event) => this.onKeyDown(event), true);
    window.addEventListener("keyup", (event) => { if (event.code === "Space") this.spaceDown = false; });
    window.addEventListener("blur", () => { this.spaceDown = false; });
  }

  /** iframe の中の Ctrl+ホイール。point は窓のある画面上の位置(#stage 基準) */
  zoomAtStagePoint(deltaY: number, deltaMode: number, point: Point): void {
    this.controller.setCamera(zoomAt(this.controller.state.camera, wheelFactor(deltaY, deltaMode), point));
  }

  pan(dx: number, dy: number): void {
    this.controller.setCamera(panCamera(this.controller.state.camera, dx, dy));
  }

  private onPointerDown(event: PointerEvent, stage: HTMLElement): void {
    if (event.button === MIDDLE_BUTTON || (event.button === 0 && this.spaceDown)) {
      event.preventDefault();
      this.capture(stage, event, { kind: "pan", last: { x: event.clientX, y: event.clientY } });
      return;
    }
    if (event.button !== 0) return;
    if (this.hooks.toolPointerDown(event, stage)) return;
    const target = event.target as HTMLElement;
    const handle = target.closest<HTMLElement>("[data-handle]");
    const id = target.closest<HTMLElement>("[data-object]")?.dataset.object;
    if (!id) {
      if (!target.closest(".debug-window, #debug-dock")) this.controller.select([]);
      return;
    }
    if (handle) return this.startResize(stage, event, id, handle.dataset.handle as string);
    const ids = event.shiftKey ? toggle(this.controller.selected, id) : this.controller.selected.includes(id) ? [...this.controller.selected] : [id];
    this.controller.select(ids);
    const movable = this.controller.selected.filter((item) => !findObject(this.controller.state, item)?.locked);
    if (!movable.length) return;
    // ここではまだポインターを捕まえない。捕まえるとダブルクリックが背景に届き、窓に入れなくなる
    this.gesture = { kind: "move", start: this.controller.state, origin: { x: event.clientX, y: event.clientY }, ids: movable, moved: false, pointerId: event.pointerId };
  }

  private startResize(stage: HTMLElement, event: PointerEvent, id: string, handle: string): void {
    const object = findObject(this.controller.state, id);
    if (!object || object.locked) return;
    event.stopPropagation();
    const size = this.controller.sizeOf(object);
    const corner = { x: handle.includes("w") ? 0 : 1, y: handle.includes("n") ? 0 : 1 };
    const anchor = { x: object.x + (1 - corner.x) * size.width * object.scale, y: object.y + (1 - corner.y) * size.height * object.scale };
    const pointer = toCanvas(this.controller.state.camera, stagePoint(event));
    const startDistance = Math.max(1, Math.hypot(pointer.x - anchor.x, pointer.y - anchor.y));
    this.capture(stage, event, { kind: "resize", start: this.controller.state, id, anchor, corner, startDistance });
  }

  private onPointerMove(event: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture) return;
    if (gesture.kind === "pan") {
      this.pan(event.clientX - gesture.last.x, event.clientY - gesture.last.y);
      gesture.last = { x: event.clientX, y: event.clientY };
    } else if (gesture.kind === "move") {
      const dx = event.clientX - gesture.origin.x;
      const dy = event.clientY - gesture.origin.y;
      if (!gesture.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      if (!gesture.moved) {
        document.querySelector<HTMLElement>("#stage")?.setPointerCapture(gesture.pointerId);
        window.getSelection()?.removeAllRanges();
      }
      gesture.moved = true;
      const zoom = this.controller.state.camera.zoom;
      const delta = this.hooks.moveAdjustment?.(gesture.start, gesture.ids, dx / zoom, dy / zoom, event.altKey) ?? { dx: dx / zoom, dy: dy / zoom };
      this.controller.preview(moveObjects(gesture.start, gesture.ids, delta.dx, delta.dy));
    } else {
      this.resizeTo(gesture, toCanvas(this.controller.state.camera, stagePoint(event)));
    }
  }

  private resizeTo(gesture: Extract<Gesture, { kind: "resize" }>, pointer: Point): void {
    const object = findObject(gesture.start, gesture.id);
    if (!object) return;
    const ratio = Math.hypot(pointer.x - gesture.anchor.x, pointer.y - gesture.anchor.y) / gesture.startDistance;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, object.scale * ratio));
    const size = this.controller.sizeOf(object);
    const x = gesture.anchor.x - (1 - gesture.corner.x) * size.width * scale;
    const y = gesture.anchor.y - (1 - gesture.corner.y) * size.height * scale;
    this.controller.preview(setPosition(setScale(gesture.start, gesture.id, scale), gesture.id, x, y));
  }

  private onPointerUp(event: PointerEvent, stage: HTMLElement): void {
    const gesture = this.gesture;
    if (!gesture) return;
    this.gesture = null;
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    this.hooks.clearMoveGuides?.();
    stage.classList.remove("panning");
    if (gesture.kind !== "pan") this.controller.commitFrom(gesture.start);
  }

  private capture(stage: HTMLElement, event: PointerEvent, gesture: Gesture): void {
    this.gesture = gesture;
    stage.setPointerCapture(event.pointerId);
    if (gesture.kind === "pan") stage.classList.add("panning");
  }

  private onDoubleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.closest("[data-handle], .debug-window, #debug-dock")) return;
    const element = target.closest<HTMLElement>("[data-object]");
    const id = element?.dataset.object;
    if (id) this.hooks.enterWindow(id);
    else if (!element) this.hooks.exitWindow();
  }

  private onWheel(event: WheelEvent): void {
    if ((event.target as HTMLElement).closest(".debug-window")) return;
    event.preventDefault();
    this.zoomAtStagePoint(event.deltaY, event.deltaMode, stagePoint(event));
  }

  private onContextMenu(event: MouseEvent): void {
    const id = (event.target as HTMLElement).closest<HTMLElement>("[data-object]")?.dataset.object;
    if (!id) return;
    event.preventDefault();
    if (!this.controller.selected.includes(id)) this.controller.select([id]);
    this.hooks.openContextMenu(id, event.clientX, event.clientY);
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (isTyping(event.target)) return;
    if (event.code === "Space" && !event.repeat) { this.spaceDown = true; event.preventDefault(); return; }
    if (event.key === "Escape") return this.onEscape();
    if (!(event.ctrlKey || event.metaKey)) return;
    const handled = this.onShortcut(event);
    if (handled) { event.preventDefault(); event.stopPropagation(); }
  }

  private onEscape(): void {
    if (document.querySelector(".context-menu, .confirm-popover, .menu-popover:not([hidden])")) return;
    if (this.hooks.isToolActive()) return;
    if (this.controller.entered) this.hooks.exitWindow();
    else this.controller.select([]);
  }

  private onShortcut(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) { this.controller.undo(); return true; }
    if (key === "y" || (key === "z" && event.shiftKey)) { this.controller.redo(); return true; }
    if (event.code === "Digit0" || key === "0") { this.hooks.fitAll(); return true; }
    if (event.code === "Digit1" || key === "1") { this.hooks.resetZoom(); return true; }
    if (event.code === "BracketRight") { applyLayerAction(this.controller, event.shiftKey ? "front" : "forward"); return true; }
    if (event.code === "BracketLeft") { applyLayerAction(this.controller, event.shiftKey ? "back" : "backward"); return true; }
    return false;
  }
}

function toggle(list: ReadonlyArray<string>, id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}
