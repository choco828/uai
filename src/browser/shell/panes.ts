import type { DevicePreset } from "../../core/devices.js";
import type { PaneName } from "../../shared/protocol.js";
import { DEFAULT_VIEW, layoutView, panView, zoomView, type Point, type ViewState } from "../../shared/view.js";

const PANES = ["before", "after"] as const;

export class Panes {
  private device: DevicePreset | null = null;
  private view: ViewState = DEFAULT_VIEW;
  private onScaleChange: (scale: number) => void = () => undefined;

  constructor(private readonly syncToggle: () => boolean) {
    const observer = new ResizeObserver(() => this.layout());
    for (const pane of PANES) {
      const viewport = this.viewportOf(pane);
      if (viewport) observer.observe(viewport);
    }
  }

  onScale(listener: (scale: number) => void): void { this.onScaleChange = listener; }

  setDevice(device: DevicePreset): void {
    const changed = this.device?.id !== device.id;
    this.device = device;
    if (changed) this.view = DEFAULT_VIEW;
    for (const pane of PANES) {
      const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
      const phone = frame.parentElement as HTMLElement;
      frame.width = String(device.width);
      frame.height = String(device.height);
      frame.style.width = `${device.width}px`;
      frame.style.height = `${device.height}px`;
      frame.style.borderRadius = `${device.radius}px`;
      phone.style.width = `${device.width}px`;
      phone.style.height = `${device.height}px`;
      const top = phone.querySelector(".safe-safe.top") as HTMLElement;
      const bottom = phone.querySelector(".safe-safe.bottom") as HTMLElement;
      top.style.height = `${device.safeArea.top}px`;
      bottom.style.height = `${device.safeArea.bottom}px`;
      frame.contentWindow?.postMessage({
        source: "uai", type: "setDevice", pane, safeArea: device.safeArea
      }, location.origin);
    }
    this.layout();
  }

  /** 画面枠の中の点(px)を中心に拡大縮小する。点を省くと枠の中央。 */
  zoomAt(pane: PaneName, factor: number, anchor?: Point): void {
    const viewport = this.viewportOf(pane);
    if (!this.device || !viewport) return;
    const size = { width: viewport.clientWidth, height: viewport.clientHeight };
    const point = anchor ?? { x: size.width / 2, y: size.height / 2 };
    this.view = zoomView(size, this.device, this.view, factor, point);
    this.layout();
  }

  /** モック上の座標(端末の px)を中心に拡大縮小する。iframe の中のホイール操作用。 */
  zoomAtDevicePoint(pane: PaneName, factor: number, point: Point): void {
    const viewport = this.viewportOf(pane);
    if (!this.device || !viewport) return;
    const current = layoutView({ width: viewport.clientWidth, height: viewport.clientHeight }, this.device, this.view);
    this.zoomAt(pane, factor, { x: current.x + point.x * current.scale, y: current.y + point.y * current.scale });
  }

  pan(dx: number, dy: number): void {
    this.view = panView(this.view, dx, dy);
    this.layout();
  }

  resetView(): void {
    this.view = DEFAULT_VIEW;
    this.layout();
  }

  layout(): void {
    if (!this.device) return;
    let scale = 1;
    for (const pane of PANES) {
      const viewport = this.viewportOf(pane);
      const phone = viewport?.querySelector(".phone") as HTMLElement | null;
      if (!viewport || !phone) continue;
      const result = layoutView({ width: viewport.clientWidth, height: viewport.clientHeight }, this.device, this.view);
      phone.style.transform = `translate(${result.x}px, ${result.y}px) scale(${result.scale})`;
      scale = result.scale;
    }
    this.onScaleChange(scale);
  }

  reload(pane: PaneName): void {
    const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
    const path = frame.dataset.currentPath || "index.html";
    frame.src = `/pane/${pane}/${path}?uai=${Date.now()}`;
  }

  navigate(pane: PaneName, path: string): void {
    const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
    frame.dataset.currentPath = path;
    frame.src = `/pane/${pane}/${path}`;
  }

  private viewportOf(pane: PaneName): HTMLElement | null {
    return document.querySelector(`.pane[data-pane="${pane}"] .viewport`);
  }
}
