import type { CanvasController } from "./canvas-controller.js";
import type { CanvasState } from "../../../shared/canvas-model.js";

// キャンバスのツール(メモ・ペン・消しゴム)と、追加のオブジェクトの描画・右クリックの登録口。
// メモ・画像・線はそれぞれ別のファイルで作り、ここに登録する(canvas-extras.ts から)。

// interact: 窓の覆いを外し、変更前も変更後も明るいまま中のボタンを押せる(窓はタイトルバーで動かす)
export type CanvasTool = "pointer" | "interact" | "note" | "pen" | "eraser";

const TOOL_BUTTONS: Record<Exclude<CanvasTool, "pointer">, { id: string; key: string }> = {
  interact: { id: "interact-mode", key: "i" },
  note: { id: "note-mode", key: "n" },
  pen: { id: "pen-mode", key: "p" },
  eraser: { id: "eraser-mode", key: "e" }
};

/** true を返したら、その pointerdown はツールが処理した(選択や移動はしない) */
export type ToolPointerHandler = (event: PointerEvent, stage: HTMLElement) => boolean;
/** オブジェクトの DOM を描く。controller の状態が変わるたびに呼ばれる */
export type ExtraRenderer = (controller: CanvasController, canvas: HTMLElement) => void;
/** 右クリックメニューを出したら true */
export type ExtraContextMenu = (id: string, x: number, y: number) => boolean;

export class CanvasTools {
  private tool: CanvasTool = "pointer";
  private listeners = new Set<(tool: CanvasTool) => void>();
  private handlers = new Map<CanvasTool, ToolPointerHandler>();
  readonly renderers: ExtraRenderer[] = [];
  readonly contextMenus: ExtraContextMenu[] = [];
  readonly propertyRenderers: Array<(controller: CanvasController) => void> = [];
  moveAdjustment?: (start: CanvasState, ids: string[], dx: number, dy: number, alt: boolean) => { dx: number; dy: number };
  clearMoveGuides?: () => void;

  /**
   * @param onCanvasTool キャンバスのツールを選んだとき(iframe のツールを戻し、窓から出るため)
   */
  constructor(private readonly onCanvasTool: () => void) {}

  get current(): CanvasTool { return this.tool; }

  install(): void {
    for (const [tool, { id, key }] of Object.entries(TOOL_BUTTONS) as Array<[CanvasTool, { id: string; key: string }]>) {
      document.querySelector(`#${id}`)?.addEventListener("click", () => this.set(this.tool === tool ? "pointer" : tool));
      document.addEventListener("keydown", (event) => {
        if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key.toLowerCase() === key) this.set(this.tool === tool ? "pointer" : tool);
      });
    }
    document.querySelector("#object-mode")?.addEventListener("click", () => this.set("pointer"));
    document.addEventListener("keydown", (event) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape" || event.key.toLowerCase() === "v") this.set("pointer");
    });
  }

  subscribe(listener: (tool: CanvasTool) => void): void { this.listeners.add(listener); }

  /** キャンバスのツールの pointerdown の処理を登録する(ペンの描画など) */
  onPointerDown(tool: CanvasTool, handler: ToolPointerHandler): void { this.handlers.set(tool, handler); }

  /** canvas-input.ts から呼ぶ */
  handlePointerDown(event: PointerEvent, stage: HTMLElement): boolean {
    return this.handlers.get(this.tool)?.(event, stage) ?? false;
  }

  set(tool: CanvasTool): void {
    if (tool === this.tool) return;
    this.tool = tool;
    for (const [name, { id }] of Object.entries(TOOL_BUTTONS)) {
      document.querySelector(`#${id}`)?.setAttribute("aria-pressed", String(name === tool));
    }
    document.querySelector("#object-mode")?.setAttribute("aria-pressed", String(tool === "pointer"));
    document.body.dataset.canvasTool = tool;
    if (tool !== "pointer") this.onCanvasTool();
    for (const listener of this.listeners) listener(tool);
  }
}

export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}
