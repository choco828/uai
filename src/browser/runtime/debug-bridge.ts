import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import type { DebugPanelDef } from "../../shared/debug.js";

export function installDebugBridge(pane: PaneName, send: (message: UaiMessage) => void): void {
  function report(): void {
    const panels = window.__uaiDebug?.panels;
    if (!panels) return;
    const serializable: DebugPanelDef[] = Array.from(panels.values()).map((panel) => ({
      name: panel.name,
      controls: panel.controls.map((control) => ({ ...control }))
    }));
    send({ source: "uai", type: "debugPanels", pane, panels: serializable });
  }
  window.addEventListener("uai-debug-changed", report);
  report();
}

export function handleDebugMessage(data: UaiMessage): void {
  if (data.type !== "debugInvoke") return;
  window.__uaiDebug?.invoke(data.panel, data.label, data.value);
}
