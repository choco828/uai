import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import { wheelFactor } from "../../shared/view.js";
import type { Panes } from "./panes.js";

const MIDDLE_BUTTON = 1;
const BUTTON_STEP = 1.25;

// 比較画面の拡大縮小と移動の操作を受け付ける。
// iframe の外(背景)の操作はここで直接受け、iframe の中の操作は runtime から届くメッセージで受ける。
export class ViewControls {
  constructor(private readonly panes: Panes) {
    for (const pane of ["before", "after"] as const) this.bindViewport(pane);
    this.bindButtons();
    panes.onScale((scale) => {
      const label = document.querySelector("#zoom-reset");
      if (label) label.textContent = `${Math.round(scale * 100)}%`;
    });
  }

  handleMessage(data: UaiMessage): void {
    if (data.type === "viewZoom") this.panes.zoomAtDevicePoint(data.pane, wheelFactor(data.deltaY, data.deltaMode), { x: data.x, y: data.y });
    if (data.type === "viewPan") this.panes.pan(data.dx, data.dy);
  }

  private bindViewport(pane: PaneName): void {
    const viewport = document.querySelector(`.pane[data-pane="${pane}"] .viewport`) as HTMLElement | null;
    if (!viewport) return;
    viewport.addEventListener("wheel", (event) => {
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      this.panes.zoomAt(pane, wheelFactor(event.deltaY, event.deltaMode), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    }, { passive: false });

    let last: { x: number; y: number } | null = null;
    viewport.addEventListener("pointerdown", (event) => {
      if (event.button !== MIDDLE_BUTTON) return;
      event.preventDefault();
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add("panning");
      last = { x: event.clientX, y: event.clientY };
    });
    viewport.addEventListener("pointermove", (event) => {
      if (!last) return;
      this.panes.pan(event.clientX - last.x, event.clientY - last.y);
      last = { x: event.clientX, y: event.clientY };
    });
    const stop = (event: PointerEvent) => {
      if (!last) return;
      last = null;
      viewport.classList.remove("panning");
      if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    };
    viewport.addEventListener("pointerup", stop);
    viewport.addEventListener("pointercancel", stop);
    // ホイールクリックで出る自動スクロールを止める
    viewport.addEventListener("mousedown", (event) => { if (event.button === MIDDLE_BUTTON) event.preventDefault(); });
  }

  private bindButtons(): void {
    document.querySelector("#zoom-in")?.addEventListener("click", () => this.panes.zoomAt("after", BUTTON_STEP));
    document.querySelector("#zoom-out")?.addEventListener("click", () => this.panes.zoomAt("after", 1 / BUTTON_STEP));
    document.querySelector("#zoom-reset")?.addEventListener("click", () => this.panes.resetView());
  }
}
