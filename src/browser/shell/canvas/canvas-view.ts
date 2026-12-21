import type { DevicePreset } from "../../../core/devices.js";
import type { PaneName, UaiMessage } from "../../../shared/protocol.js";
import { defaultCanvas, findObject, fitAll, parseCanvas, resetZoom, setLocked, setVisible, setTrial, toScreen, type CanvasState } from "../../../shared/canvas-model.js";
import { CanvasController, WINDOW_BORDER, WINDOW_TITLE_HEIGHT, type EditHistoryEntry, type EditHistoryHandlers } from "./canvas-controller.js";
import type { EditTarget } from "../../../shared/operation-history.js";
import { applyLayerAction, CanvasInput } from "./canvas-input.js";
import { renderLayerPanel, renderPropertyPanel } from "./panels.js";
import { showContextMenu } from "./popup.js";
import { confirmAdopt, copyAfterToBefore, windowMenuItems } from "./window-actions.js";
import { frameOf, WindowRenderer } from "./window-render.js";
import { installMenubar } from "./menubar.js";
import { BoardCards } from "./cards.js";
import { confirmPopover, promptPopover } from "./popup.js";
import { CanvasTools } from "./canvas-tools.js";
import { installExtras } from "./canvas-extras.js";
import { CheckpointsUi } from "./checkpoints-ui.js";

interface StateApi { devices: DevicePreset[]; defaultDevice: string }

// キャンバス全体のまとめ役。main.ts からはこのクラスだけを使う。
export class CanvasView {
  private controller: CanvasController | null = null;
  private renderer: WindowRenderer | null = null;
  private input: CanvasInput | null = null;
  private onExit: () => void = () => undefined;
  private cards: BoardCards | null = null;
  private checkpoints: CheckpointsUi | null = null;
  private onCanvasTool: () => void = () => undefined;
  private editHistoryHandlers: EditHistoryHandlers | null = null;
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
    if (this.editHistoryHandlers) controller.setEditHistoryHandlers(this.editHistoryHandlers);
    this.renderer = new WindowRenderer(controller, this.sendTo);
    this.cards = new BoardCards(controller, (pane, message) => this.sendTo(pane, message), this.toast);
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
    void this.cards?.start();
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
    this.checkpoints = new CheckpointsUi(this.toast);
    this.checkpoints.install();
    this.installTrialBanner();
    this.render();
    if (!saved) requestAnimationFrame(() => this.fitAll());
  }

  getDevice(pane: PaneName): string {
    const object = this.controller ? findObject(this.controller.state, pane) : undefined;
    return (object && this.controller?.deviceOf(object)?.id) || this.controller?.defaultDevice || "pixel8";
  }

  isEntered(): boolean { return Boolean(this.controller?.entered); }

  getEnteredCardId(): string | null {
    const entered = this.controller?.entered;
    return entered?.startsWith("card:") ? entered : null;
  }

  enterWindow(id: string): void {
    this.controller?.select([id]);
    this.controller?.enter(id);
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

  handleReady(pane: PaneName): void {
    this.renderer?.resendDevice(pane);
    if (pane === "after") this.cards?.resendTrials();
  }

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

  setEditHistoryHandlers(handlers: EditHistoryHandlers): void {
    this.editHistoryHandlers = handlers;
    this.controller?.setEditHistoryHandlers(handlers);
  }

  recordEdit(entry: EditHistoryEntry): void { this.controller?.recordEdit(entry); }

  reloadEditTarget(target: EditTarget): void {
    if (target.kind === "card") this.cards?.reloadCard(target.card);
    else this.reload(target.pane);
  }

  reloadCard(card: string): void { this.cards?.reloadCard(card); }

  refreshBoards(): void { this.cards?.refreshSoon(); }
  refreshCheckpoints(): void { void this.checkpoints?.refresh(); }

  handleCardReady(card: string): void { this.cards?.handleCardReady(card); }
  handleCardSize(card: string, width: number, height: number): void { this.cards?.handleCardSize(card, width, height); }
  handleTryFailed(board: string): void { this.cards?.handleTryFailed(board); }

  private installTrialBanner(): void {
    const banner = document.querySelector<HTMLElement>("#after-trial-banner");
    if (!banner) return;
    banner.addEventListener("pointerdown", (event) => event.stopPropagation());
    banner.addEventListener("dblclick", (event) => event.stopPropagation());
    document.querySelector("#trial-banner-apply")?.addEventListener("click", () => { void this.applyAndAdoptTrials(false); });
    document.querySelector("#trial-banner-clear")?.addEventListener("click", () => { this.clearTrials(); });
  }

  private activeTrials(): Record<string, string> {
    const entries = Object.entries(this.controller?.state.trials || {}).filter(([, letter]) => letter && letter !== "original");
    return Object.fromEntries(entries);
  }

  private clearTrials(): void {
    const controller = this.controller;
    if (!controller) return;
    const keys = Object.keys(controller.state.trials || {});
    if (!keys.length) return;
    let next = controller.state;
    for (const board of keys) next = setTrial(next, board, null);
    controller.apply(next);
  }

  private renderTrialBanner(): void {
    const afterWindow = document.querySelector<HTMLElement>('.canvas-window[data-window="after"]');
    const banner = document.querySelector<HTMLElement>("#after-trial-banner");
    if (!afterWindow || !banner) return;
    const entries = Object.entries(this.activeTrials());
    const hasTrials = entries.length > 0;
    afterWindow.classList.toggle("has-trials", hasTrials);
    banner.hidden = !hasTrials;
    if (!hasTrials) return;
    const text = banner.querySelector<HTMLElement>(".trial-banner-text");
    if (text) text.textContent = `仮当て中(モック未保存): ${entries.map(([board, letter]) => `${board} の ${letter}`).join("、")}`;
  }

  private async applyAndAdoptTrials(adopt: boolean): Promise<void> {
    const controller = this.controller;
    if (!controller) return;
    const trials = { ...(controller.state.trials || {}) };
    try {
      for (const [board, letter] of Object.entries(trials)) {
        if (letter === "original") continue;
        const applied = await fetch(`/api/boards/${encodeURIComponent(board)}/apply`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ letter })
        });
        const value = await applied.json() as { error?: string };
        if (!applied.ok) throw new Error(value.error || "仮当て中の案をモックに保存できませんでした");
        if (adopt) {
          const patched = await fetch(`/api/boards/${encodeURIComponent(board)}/variants/${encodeURIComponent(letter)}`, {
            method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ adopted: true })
          });
          const patchValue = await patched.json() as { error?: string };
          if (!patched.ok) throw new Error(patchValue.error || "案を確定済みにできませんでした");
        }
        let next = controller.state;
        next = setTrial(next, board, null);
        controller.apply(next);
      }
      await this.cards?.refresh();
      if (!adopt) this.toast("仮当て中の案をモックに保存しました");
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "仮当て中の案をモックに保存できませんでした");
      throw cause;
    }
  }

  handlePartMenu(data: { id: string; path: string; x: number; y: number; width: number; height: number }): void {
    const controller = this.controller;
    if (!controller) return;
    const object = findObject(controller.state, "after");
    if (!object) return;
    const stage = document.querySelector<HTMLElement>("#stage");
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const point = toScreen(controller.state.camera, {
      x: object.x + (WINDOW_BORDER + data.x) * object.scale,
      y: object.y + (WINDOW_BORDER + WINDOW_TITLE_HEIGHT + data.y) * object.scale
    });
    showContextMenu(point.x + rect.left, point.y + rect.top, [
      {
        label: "この部品でお題を作る",
        action: () => promptPopover("お題の名前(英小文字・数字・ハイフン)", "hpbar", (name) => { void this.createBoard(name, data); })
      }
    ]);
  }

  private async createBoard(name: string, data: { id: string; path: string; x: number; y: number; width: number; height: number }): Promise<void> {
    try {
      const response = await fetch("/api/boards", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, target: data.id, screen: data.path, width: data.width, height: data.height })
      });
      const value = await response.json() as { error?: string };
      if (!response.ok) throw new Error(value.error || "お題を作成できませんでした");
      this.toast("お題を作成しました");
      await this.cards?.refresh();
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "お題を作成できませんでした");
    }
  }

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
    const trials = pane === "after" ? this.activeTrials() : undefined;
    showContextMenu(x, y, windowMenuItems(pane, object.locked, {
      adopt: () => confirmAdopt(pane, this.toast, trials, pane === "after" ? () => this.applyAndAdoptTrials(false) : undefined),
      copyAfterToBefore: () => { void copyAfterToBefore(this.toast); },
      saveCheckpoint: () => { this.checkpoints?.promptSave(pane); },
      deleteCheckpoint: pane === "before" && this.checkpoints?.activeItem() ? () => { this.checkpoints?.confirmDeleteActive(); } : undefined,
      layer: (action) => applyLayerAction(controller, action),
      toggleLock: () => controller.apply(setLocked(controller.state, id, !object.locked)),
      hide: () => controller.apply(setVisible(controller.state, id, false)),
      trials,
      applyTrials: () => { void this.applyAndAdoptTrials(false); },
      adoptAfterTrials: () => confirmAdopt(pane, this.toast, trials, () => this.applyAndAdoptTrials(true))
    }));
  }

  private render(): void {
    if (!this.controller) return;
    this.renderer?.render();
    this.cards?.syncTrials();
    this.cards?.render();
    this.renderTrialBanner();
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
