import type { DevicePreset } from "../../../core/devices.js";
import type { PaneName, UaiMessage } from "../../../shared/protocol.js";
import type { CanvasObject } from "../../../shared/canvas-model.js";
import type { CanvasController } from "./canvas-controller.js";

export const PANES: ReadonlyArray<PaneName> = ["before", "after"];

export function windowElement(pane: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.canvas-window[data-window="${pane}"]`);
}

export function frameOf(pane: PaneName): HTMLIFrameElement | null {
  return document.querySelector<HTMLIFrameElement>(`#${pane}-frame`);
}

// 状態に合わせて、キャンバスと窓の DOM を描き直す。
export class WindowRenderer {
  private appliedDevice = new Map<PaneName, string>();

  constructor(private readonly controller: CanvasController, private readonly sendTo: (pane: PaneName, message: UaiMessage) => void) {}

  render(): void {
    const { state, selected, entered } = this.controller;
    const canvas = document.querySelector<HTMLElement>("#canvas");
    if (canvas) canvas.style.transform = `translate(${state.camera.x}px, ${state.camera.y}px) scale(${state.camera.zoom})`;
    document.body.toggleAttribute("data-entered", Boolean(entered));
    if (entered) document.body.dataset.entered = entered;
    state.objects.forEach((object, index) => {
      if (object.kind !== "window") return;
      const element = windowElement(object.id);
      if (!element) return;
      element.hidden = !object.visible;
      element.style.transform = `translate(${object.x}px, ${object.y}px) scale(${object.scale})`;
      element.style.zIndex = String(index + 1);
      element.classList.toggle("selected", selected.includes(object.id));
      element.classList.toggle("locked", object.locked);
      element.classList.toggle("entered", entered === object.id);
      element.classList.toggle("dimmed", Boolean(entered && entered !== object.id));
      this.applyDevice(object);
    });
    const zoom = document.querySelector("#zoom-reset");
    if (zoom) zoom.textContent = `${Math.round(state.camera.zoom * 100)}%`;
  }

  /** iframe を読み込み直したとき(ready)に、その窓の端末をもう一度伝える */
  resendDevice(pane: PaneName): void {
    this.appliedDevice.delete(pane);
    const object = this.controller.state.objects.find((item) => item.id === pane);
    if (object) this.applyDevice(object);
  }

  private applyDevice(object: CanvasObject): void {
    const pane = object.id as PaneName;
    const device = this.controller.deviceOf(object);
    if (!device || this.appliedDevice.get(pane) === device.id) return;
    const frame = frameOf(pane);
    const phone = frame?.parentElement;
    if (!frame || !phone) return;
    this.appliedDevice.set(pane, device.id);
    sizeFrame(frame, phone, device);
    const label = windowElement(pane)?.querySelector(".window-device");
    if (label) label.textContent = device.name;
    this.sendTo(pane, { source: "uai", type: "setDevice", pane, safeArea: device.safeArea });
  }
}

function sizeFrame(frame: HTMLIFrameElement, phone: HTMLElement, device: DevicePreset): void {
  frame.width = String(device.width);
  frame.height = String(device.height);
  frame.style.width = `${device.width}px`;
  frame.style.height = `${device.height}px`;
  frame.style.borderRadius = `${device.radius}px`;
  phone.style.width = `${device.width}px`;
  phone.style.height = `${device.height}px`;
  const top = phone.querySelector<HTMLElement>(".safe-safe.top");
  const bottom = phone.querySelector<HTMLElement>(".safe-safe.bottom");
  if (top) top.style.height = `${device.safeArea.top}px`;
  if (bottom) bottom.style.height = `${device.safeArea.bottom}px`;
}
