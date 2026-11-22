import type { DevicePreset } from "../../../core/devices.js";
import type { PaneName } from "../../../shared/protocol.js";
import {
  commit, createHistory, findObject, redo, replacePresent, setCamera, undo,
  type Camera, type CanvasObject, type CanvasState, type History, type Size
} from "../../../shared/canvas-model.js";

const SAVE_DELAY_MS = 500;
/** 窓の見出しの高さと枠線(app.css の .window-title / .canvas-window と合わせる) */
export const WINDOW_TITLE_HEIGHT = 36;
export const WINDOW_BORDER = 1;

// キャンバスの状態・履歴・選択・窓に入っているかを持ち、変わったら購読者に知らせて保存する。
export class CanvasController {
  private history: History;
  private listeners = new Set<() => void>();
  private saveTimer: number | undefined;
  private selection: string[] = [];
  private enteredPane: PaneName | null = null;
  devices: DevicePreset[] = [];
  defaultDevice = "pixel8";

  constructor(initial: CanvasState, private readonly persist: (state: CanvasState) => Promise<void>) {
    this.history = createHistory(initial);
  }

  get state(): CanvasState { return this.history.present; }
  get selected(): ReadonlyArray<string> { return this.selection; }
  get entered(): PaneName | null { return this.enteredPane; }

  subscribe(listener: () => void): void { this.listeners.add(listener); }

  /** 履歴に積む変更 */
  apply(next: CanvasState): void {
    if (next === this.state) return;
    this.history = commit(this.history, next);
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
    this.changed(true);
  }

  setCamera(camera: Camera): void {
    this.history = replacePresent(this.history, setCamera(this.state, camera));
    this.changed(true);
  }

  undo(): void { this.travel(undo); }
  redo(): void { this.travel(redo); }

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

  enter(pane: PaneName | null): void {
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
