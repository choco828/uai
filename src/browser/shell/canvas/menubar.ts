import type { LayerAction } from "./canvas-input.js";
import { setIcon } from "../icons.js";

export interface MenubarActions {
  undo(): void;
  redo(): void;
  layer(action: LayerAction): void;
  fitAll(): void;
  resetZoom(): void;
}

const COLLAPSE_KEY = "uai.dock.";

// メニューバーのドロップダウンと、右のパネルの折りたたみ。
export function installMenubar(actions: MenubarActions): void {
  const handlers: Record<string, () => void> = {
    undo: actions.undo,
    redo: actions.redo,
    forward: () => actions.layer("forward"),
    backward: () => actions.layer("backward"),
    front: () => actions.layer("front"),
    back: () => actions.layer("back"),
    fit: actions.fitAll,
    reset: actions.resetZoom,
    "toggle-layers": () => toggleDock("layer"),
    "toggle-properties": () => toggleDock("property")
  };
  document.querySelectorAll<HTMLButtonElement>(".menu-button").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const popover = document.querySelector<HTMLElement>(`[data-menu-popover="${button.dataset.menu}"]`);
      const open = Boolean(popover?.hidden);
      closeMenus();
      if (popover && open) {
        popover.hidden = false;
        button.setAttribute("aria-expanded", "true");
      }
    });
  });
  document.querySelectorAll<HTMLButtonElement>(".menu-popover [data-action]").forEach((item) => {
    item.addEventListener("click", () => {
      closeMenus();
      handlers[item.dataset.action as string]?.();
    });
  });
  document.addEventListener("pointerdown", (event) => {
    if (!(event.target as Element).closest(".menu")) closeMenus();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenus(); });
  document.querySelectorAll<HTMLButtonElement>("[data-collapse]").forEach((button) => {
    setIcon(button, "chevron", "折りたたむ / 開く");
    button.addEventListener("click", () => toggleDock(button.dataset.collapse as string));
    restoreDock(button.dataset.collapse as string);
  });
}

function closeMenus(): void {
  document.querySelectorAll<HTMLElement>(".menu-popover").forEach((popover) => { popover.hidden = true; });
  document.querySelectorAll(".menu-button").forEach((button) => button.setAttribute("aria-expanded", "false"));
}

function dockPanel(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`#${name}-panel`);
}

function setCollapsed(name: string, collapsed: boolean): void {
  const panel = dockPanel(name);
  if (!panel) return;
  panel.classList.toggle("collapsed", collapsed);
  panel.querySelector("[data-collapse]")?.setAttribute("aria-expanded", String(!collapsed));
}

function toggleDock(name: string): void {
  const collapsed = !dockPanel(name)?.classList.contains("collapsed");
  setCollapsed(name, collapsed);
  try { localStorage.setItem(COLLAPSE_KEY + name, collapsed ? "closed" : "open"); }
  catch { /* 保存できない環境では、折りたたみを次回に持ち越さないだけ */ }
}

function restoreDock(name: string): void {
  try { setCollapsed(name, localStorage.getItem(COLLAPSE_KEY + name) === "closed"); }
  catch { /* 読めない環境では、開いた状態で始める */ }
}
