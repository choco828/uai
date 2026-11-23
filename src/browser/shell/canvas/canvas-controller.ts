import type { DevicePreset } from "../../../core/devices.js";
import type { PaneName } from "../../../shared/protocol.js";
import {
  commit, createHistory, findObject, redo, replacePresent, setCamera, undo,
  type Camera, type CanvasObject, type CanvasState, type History, type Size
} from "../../../shared/canvas-model.js";
import { createOperationHistory, discardLatestOperation, pushOperation, redoOperation, replaceLatestOperation, undoOperation, type OperationHistory } from "../../../shared/operation-history.js";

const SAVE_DELAY_MS = 500;
/** 窓の見出しの高さと枠線(app.css の .window-title / .canvas-window と合わせる) */
export const WINDOW_TITLE_HEIGHT = 36;
export const WINDOW_BORDER = 1;
export type EditHistoryEntry = Extract<import("../../../shared/operation-history.js").OperationEntry, { kind: "edit" }>;
export interface EditHistoryHandlers {
  undo(entry: EditHistoryEntry): Promise<"done" | "missing" | "blocked" | "failed">;
  redo(entry: EditHistoryEntry): Promise<string | null>;
}

// キャンバスの状態・履歴・選択・窓に入っているかを持ち、変わったら購読者に知らせて保存する。
export class CanvasController {
  private history: History;
  private operations: OperationHistory = createOperationHistory();
  private editHandlers: EditHistoryHandlers | null = null;
  private historyBusy = false;
  private listeners = new Set<() => void>();
  private saveTimer: number | undefined;
  private selection: string[] = [];
  private enteredPane: string | null = null;
  devices: DevicePreset[] = [];
  defaultDevice = "pixel8";

  constructor(initial: CanvasState, private readonly persist: (state: CanvasState) => Promise<void>) {
    this.history = createHistory(initial);
  }

  get state(): CanvasState { return this.history.present; }
  get selected(): ReadonlyArray<string> { return this.selection; }
  get entered(): string | null { return this.enteredPane; }

  setEditHistoryHandlers(handlers: EditHistoryHandlers): void { this.editHandlers = handlers; }

  subscribe(listener: () => void): void { this.listeners.add(listener); }

  /** 履歴に積む変更 */
  apply(next: CanvasState): void {
    if (next === this.state) return;
    this.history = commit(this.history, next);
    this.recordCanvasOperation();
    this.changed(true);
  }

  /** 履歴に積まない変更(ドラッグの途中経過) */
  preview(next: CanvasState): void {
    this.history = replacePresent(this.history, next);
    this.changed(true);
  }

  /** ドラッグの終わりに、始めた時点の状態からの変更として 1 回だけ積む */
  commitFrom(start: CanvasState): void {
    const current = this.state;
    if (current === start) return;
    this.history = commit(replacePresent(this.history, start), current);
    this.recordCanvasOperation();
    this.changed(true);
  }

  setCamera(camera: Camera): void {
    this.history = replacePresent(this.history, setCamera(this.state, camera));
    this.changed(true);
  }

  undo(): void { void this.undoLatest(); }
  redo(): void { void this.redoLatest(); }

  recordEdit(entry: EditHistoryEntry): void {
    this.history = { ...this.history, future: [] };
    this.operations = pushOperation(this.operations, entry);
    this.trimCanvasPast();
  }

  select(ids: ReadonlyArray<string>): void {
    const unlocked = ids.filter((id) => !findObject(this.state, id)?.locked);
    if (unlocked.join("\n") === this.selection.join("\n")) return;
    this.selection = unlocked;
    this.changed(false);
  }

  /** レイヤーパネルからは、ロックされたものも選べる(表示とロックの切り替えのため) */
  selectFromLayers(id: string): void {
    this.selection = [id];
    this.changed(false);
  }

  enter(pane: string | null): void {
    if (this.enteredPane === pane) return;
    this.enteredPane = pane;
    this.changed(false);
  }

  deviceOf(object: CanvasObject): DevicePreset | undefined {
    return this.devices.find((item) => item.id === object.device) ?? this.devices.find((item) => item.id === this.defaultDevice);
  }

  /** scale を掛ける前の、オブジェクトの外形の大きさ */
  sizeOf(object: CanvasObject): Size {
    if (object.kind !== "window") return { width: Number(object.width ?? 320), height: Number(object.height ?? 200) };
    const device = this.deviceOf(object);
    return {
      width: (device?.width ?? 400) + WINDOW_BORDER * 2,
      height: (device?.height ?? 800) + WINDOW_TITLE_HEIGHT + WINDOW_BORDER * 2
    };
  }

  /** 保存待ちがあれば、すぐに保存する */
  async flush(): Promise<void> {
    if (this.saveTimer === undefined) return;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    await this.persist(this.state);
  }

  private travel(step: (history: History) => History): void {
    const camera = this.state.camera;
    const moved = step(this.history);
    if (moved === this.history) return;
    // 元に戻すのは配置だけ。見ている場所(カメラ)は動かさない
    this.history = replacePresent(moved, setCamera(moved.present, camera));
    const ids = new Set(this.state.objects.map((object) => object.id));
    this.selection = this.selection.filter((id) => ids.has(id));
    this.changed(true);
  }

  private recordCanvasOperation(): void {
    this.operations = pushOperation(this.operations, { kind: "canvas" });
    this.trimCanvasPast();
  }

  private trimCanvasPast(): void {
    const count = this.operations.past.filter((item) => item.kind === "canvas").length;
    if (this.history.past.length > count) this.history = { ...this.history, past: count ? this.history.past.slice(-count) : [] };
  }

  private async undoLatest(): Promise<void> {
    if (this.historyBusy) return;
    this.historyBusy = true;
    try {
      while (true) {
        const item = this.operations.past.at(-1);
        if (!item) return;
        if (item.kind === "canvas") {
          this.travel(undo);
          this.operations = undoOperation(this.operations);
          return;
        }
        if (!this.editHandlers) return;
        const result = await this.editHandlers.undo(item);
        if (result === "missing") {
          this.operations = discardLatestOperation(this.operations);
          continue;
        }
        if (result === "done") this.operations = undoOperation(this.operations);
        return;
      }
    } finally { this.historyBusy = false; }
  }

  private async redoLatest(): Promise<void> {
    if (this.historyBusy) return;
    this.historyBusy = true;
    try {
      const item = this.operations.future.at(-1);
      if (!item) return;
      if (item.kind === "canvas") {
        this.travel(redo);
        this.operations = redoOperation(this.operations);
        return;
      }
      if (!this.editHandlers) return;
      const id = await this.editHandlers.redo(item);
      if (!id) return;
      this.operations = replaceLatestOperation(redoOperation(this.operations), { ...item, id });
    } finally { this.historyBusy = false; }
  }

  private changed(save: boolean): void {
    for (const listener of this.listeners) listener();
    if (!save) return;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = undefined;
      void this.persist(this.state);
    }, SAVE_DELAY_MS);
  }
}
