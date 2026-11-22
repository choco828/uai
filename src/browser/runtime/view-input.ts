import type { PaneName, UaiMessage } from "../../shared/protocol.js";

const MIDDLE_BUTTON = 1;

// モックの iframe の中で起きた拡大縮小(Ctrl + ホイール)と移動(ホイールを押しながらドラッグ)を、
// 外側の画面へ伝える。iframe の中の操作は外側に届かないため。
export function installViewInput(pane: PaneName, send: (message: UaiMessage) => void): void {
  let dragging: { x: number; y: number } | null = null;

  document.addEventListener("wheel", (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    send({ source: "uai", type: "viewZoom", pane, deltaY: event.deltaY, deltaMode: event.deltaMode, x: event.clientX, y: event.clientY });
  }, { passive: false, capture: true });

  document.addEventListener("mousedown", (event) => {
    if (event.button !== MIDDLE_BUTTON) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = { x: event.screenX, y: event.screenY };
    document.documentElement.style.cursor = "grabbing";
  }, { capture: true });

  document.addEventListener("mousemove", (event) => {
    if (!dragging) return;
    const dx = event.screenX - dragging.x;
    const dy = event.screenY - dragging.y;
    dragging = { x: event.screenX, y: event.screenY };
    if (dx || dy) send({ source: "uai", type: "viewPan", pane, dx, dy });
  }, { capture: true });

  const stop = (event: MouseEvent) => {
    if (!dragging || event.button !== MIDDLE_BUTTON) return;
    event.preventDefault();
    dragging = null;
    document.documentElement.style.cursor = "";
  };
  document.addEventListener("mouseup", stop, { capture: true });
  // ホイールクリックでリンクが新しいタブに開かないようにする
  document.addEventListener("auxclick", (event) => { if (event.button === MIDDLE_BUTTON) event.preventDefault(); }, { capture: true });
  window.addEventListener("blur", () => { dragging = null; document.documentElement.style.cursor = ""; });
}
