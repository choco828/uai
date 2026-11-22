import type { CanvasController } from "./canvas-controller.js";
import type { CanvasTools } from "./canvas-tools.js";
import { installNoteAndImage } from "./canvas-note-image.js";
import { installCanvasStrokes } from "./canvas-strokes.js";

/**
 * メモ・参考画像・線の登録をここにまとめる。
 * 担当ごとに 1 行ずつ足す(例: installNotes(controller, tools, toast))。
 */
export function installExtras(controller: CanvasController, tools: CanvasTools, toast: (message: string) => void): void {
  installNoteAndImage(controller, tools, toast);
  installCanvasStrokes(controller, tools, toast);
}
