import type { DevicePreset } from "../../core/devices.js";

export class Panes {
  constructor(private readonly syncToggle: () => boolean) {}

  setDevice(device: DevicePreset): void {
    for (const pane of ["before", "after"] as const) {
      const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
      const phone = frame.parentElement as HTMLElement;
      const viewport = phone.parentElement as HTMLElement;
      frame.width = String(device.width);
      frame.height = String(device.height);
      frame.style.width = `${device.width}px`;
      frame.style.height = `${device.height}px`;
      frame.style.borderRadius = `${device.radius}px`;
      phone.style.width = `${device.width}px`;
      phone.style.height = `${device.height}px`;
      const scale = Math.min((viewport.clientWidth - 32) / device.width, (viewport.clientHeight - 32) / device.height, 1);
      phone.style.transform = `scale(${Math.max(scale, 0.1)})`;
      const top = phone.querySelector(".safe-safe.top") as HTMLElement;
      const bottom = phone.querySelector(".safe-safe.bottom") as HTMLElement;
      top.style.height = `${device.safeArea.top}px`;
      bottom.style.height = `${device.safeArea.bottom}px`;
      frame.contentWindow?.postMessage({
        source: "uai", type: "setDevice", pane, safeArea: device.safeArea
      }, location.origin);
    }
  }

  reload(pane: "before" | "after"): void {
    const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
    const path = frame.dataset.currentPath || "index.html";
    frame.src = `/pane/${pane}/${path}?uai=${Date.now()}`;
  }

  navigate(pane: "before" | "after", path: string): void {
    const frame = document.querySelector(`#${pane}-frame`) as HTMLIFrameElement;
    frame.dataset.currentPath = path;
    frame.src = `/pane/${pane}/${path}`;
  }
}
