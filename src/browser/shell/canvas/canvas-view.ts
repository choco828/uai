import type { DevicePreset } from "../../../core/devices.js";
import type { PaneName, UaiMessage } from "../../../shared/protocol.js";
import { defaultCanvas, findObject, fitAll, parseCanvas, resetZoom, setLocked, setVisible, toScreen, type CanvasState } from "../../../shared/canvas-model.js";
import { CanvasController, WINDOW_BORDER, WINDOW_TITLE_HEIGHT } from "./canvas-controller.js";
import { applyLayerAction, CanvasInput } from "./canvas-input.js";
import { renderLayerPanel, renderPropertyPanel } from "./panels.js";
import { showContextMenu } from "./popup.js";
import { confirmAdopt, copyAfterToBefore, windowMenuItems } from "./window-actions.js";
import { frameOf, WindowRenderer } from "./window-render.js";
import { installMenubar } from "./menubar.js";
import { CanvasTools } from "./canvas-tools.js";
import { installExtras } from "./canvas-extras.js";

interface StateApi { devices: DevicePreset[]; defaultDevice: string }

// キャンバス全体のまとめ役。main.ts からはこのクラスだけを使う。
export class CanvasView {
  private controller: CanvasController | null = null;
  private renderer: WindowRenderer | null = null;
  private input: CanvasInput | null = null;
  private onExit: () => void = () => undefined;
  private onCanvasTool: () => void = () => undefined;
  /** キャンバスのツール(メモ・ペン・消しゴム)と、追加のオブジェクトの登録口 */
  readonly tools = new CanvasTools(() => { this.exitWindow(); this.onCanvasTool(); });

  constructor(private readonly sendTo: (pane: PaneName, message: UaiMessage) => void, private readonly toast: (message: string) => void,
    private readonly isToolActive: () => boolean) {}

  /** 窓から出たときに呼ぶ(ツールを選択ツールに戻すため) */
  onWindowExit(listener: () => void): void { this.onExit = listener; }

  /** キャンバスのツールを選んだときに呼ぶ(iframe のツールを選択ツールに戻すため) */
  onCanvasToolSelected(listener: () => void): void { this.onCanvasTool = listener; }

  async start(): Promise<void> {
    const [stateResponse, canvasResponse] = await Promise.all([fetch("/api/state"), fetch("/api/canvas")]);
    if (!stateResponse.ok) throw new Error("画面状態を取得できませんでした");
    if (!canvasResponse.ok) throw new Error("キャンバスの配置を取得できませんでした");
    const api = await stateResponse.json() as StateApi;
    const saved = (await canvasResponse.json() as { canvas: unknown }).canvas;
    const initial = saved ? withWindows(parseCanvas(saved), api) : defaultCanvas(api.defaultDevice, api.devices);
    const controller = new CanvasController(initial, (state) => this.persist(state));
    controller.devices = api.devices;
    controller.defaultDevice = api.defaultDevice;
    this.controller = controller;
    this.renderer = new WindowRenderer(controller, this.sendTo);
    this.input = new CanvasInput(controller, {
      isToolActive: () => this.isToolActive() || this.tools.current !== "pointer",
      toolPointerDown: (event, stage) => this.tools.handlePointerDown(event, stage),
      moveAdjustment: (start, ids, dx, dy, alt) => this.tools.moveAdjustment?.(start, ids, dx, dy, alt) ?? { dx, dy },
      clearMoveGuides: () => this.tools.clearMoveGuides?.(),
      enterWindow: (pane) => this.enterWindow(pane),
      exitWindow: () => this.exitWindow(),
      fitAll: () => this.fitAll(),
      resetZoom: () => this.resetZoom(),
      openContextMenu: (id, x, y) => this.openContextMenu(id, x, y)
    });
    controller.subscribe(() => this.render());
    this.input.install();
    this.tools.install();
    installExtras(controller, this.tools, this.toast);
    this.tools.subscribe(() => this.render());
    installMenubar({
      undo: () => controller.undo(),
      redo: () => controller.redo(),
      layer: (action) => applyLayerAction(controller, action),
      fitAll: () => this.fitAll(),
      resetZoom: () => this.resetZoom()
    });
    document.querySelector("#zoom-reset")?.addEventListener("click", () => this.fitAll());
    this.render();
    if (!saved) requestAnimationFrame(() => this.fitAll());
  }

  getDevice(pane: PaneName): string {
    const object = this.controller ? findObject(this.controller.state, pane) : undefined;
    return (object && this.controller?.deviceOf(object)?.id) || this.controller?.defaultDevice || "pixel8";
  }

  isEntered(): boolean { return Boolean(this.controller?.entered); }

  enterWindow(pane: PaneName): void {
    this.controller?.select([pane]);
    this.controller?.enter(pane);
  }

  /** ツールを選んだとき、どの窓にも入っていなければ変更後の窓に入る */
  enterIfNone(pane: PaneName): void {
    if (!this.controller?.entered) this.enterWindow(pane);
  }

  exitWindow(): void {
    if (!this.controller?.entered) return;
    this.controller.enter(null);
    this.onExit();
  }

  reload(pane: PaneName): void {
    const frame = frameOf(pane);
    if (frame) frame.src = `/pane/${pane}/${frame.dataset.currentPath || "index.html"}?uai=${Date.now()}`;
  }

  handleReady(pane: PaneName): void { this.renderer?.resendDevice(pane); }

  /** iframe の中の Ctrl+ホイール。x, y は iframe の中の座標(端末の px) */
  handleViewZoom(pane: PaneName, data: { deltaY: number; deltaMode: number; x: number; y: number }): void {
    const object = this.controller ? findObject(this.controller.state, pane) : undefined;
    if (!object || !this.controller || !this.input) return;
    const canvasPoint = {
      x: object.x + (WINDOW_BORDER + data.x) * object.scale,
      y: object.y + (WINDOW_BORDER + WINDOW_TITLE_HEIGHT + data.y) * object.scale
    };
    this.input.zoomAtStagePoint(data.deltaY, data.deltaMode, toScreen(this.controller.state.camera, canvasPoint));
  }

  handleViewPan(dx: number, dy: number): void { this.input?.pan(dx, dy); }

  undo(): void { this.controller?.undo(); }
  redo(): void { this.controller?.redo(); }

  private fitAll(): void {
    const stage = document.querySelector<HTMLElement>("#stage");
    const controller = this.controller;
    if (!stage || !controller) return;
    controller.setCamera(fitAll(controller.state, { width: stage.clientWidth, height: stage.clientHeight }, (object) => controller.sizeOf(object)));
  }

  private resetZoom(): void {
    const stage = document.querySelector<HTMLElement>("#stage");
    if (!stage || !this.controller) return;
    this.controller.setCamera(resetZoom(this.controller.state.camera, { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }));
  }

  private openContextMenu(id: string, x: number, y: number): void {
    const controller = this.controller;
    const object = controller ? findObject(controller.state, id) : undefined;
    if (!controller || !object) return;
    if (object.kind !== "window") {
      this.tools.contextMenus.some((menu) => menu(id, x, y));
      return;
    }
    const pane = id as PaneName;
    showContextMenu(x, y, windowMenuItems(pane, object.locked, {
      adopt: () => confirmAdopt(pane, this.toast),
      copyAfterToBefore: () => { void copyAfterToBefore(this.toast); },
      layer: (action) => applyLayerAction(controller, action),
      toggleLock: () => controller.apply(setLocked(controller.state, id, !object.locked)),
      hide: () => controller.apply(setVisible(controller.state, id, false))
    }));
  }

  private render(): void {
    if (!this.controller) return;
    this.renderer?.render();
    const canvas = document.querySelector<HTMLElement>("#canvas");
    if (canvas) for (const renderer of this.tools.renderers) renderer(this.controller, canvas);
    renderLayerPanel(this.controller);
    renderPropertyPanel(this.controller);
    for (const renderer of this.tools.propertyRenderers) renderer(this.controller);
  }

  private async persist(state: CanvasState): Promise<void> {
    try {
      const response = await fetch("/api/canvas", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(state) });
      if (!response.ok) {
        const value = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(value.error || "キャンバスの配置を保存できませんでした");
      }
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "キャンバスの配置を保存できませんでした");
    }
  }
}

/** 保存された配置に窓が欠けていたら(手で消されたなど)、初期配置の窓を足す */
function withWindows(state: CanvasState, api: StateApi): CanvasState {
  const defaults = defaultCanvas(api.defaultDevice, api.devices).objects;
  const missing = defaults.filter((object) => !findObject(state, object.id));
  return missing.length ? { ...state, objects: [...missing, ...state.objects] } : state;
}
