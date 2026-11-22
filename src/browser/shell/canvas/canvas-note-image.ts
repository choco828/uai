import type { CanvasController } from "./canvas-controller.js";
import type { CanvasTools } from "./canvas-tools.js";
import { installImages } from "./canvas-images.js";
import { installNotes } from "./canvas-notes.js";
import { installObjectActions } from "./canvas-object-actions.js";

/** メモ・参考画像の機能をまとめて登録する(canvas-extras.ts から 1 行で呼ぶ) */
export function installNoteAndImage(controller: CanvasController, tools: CanvasTools, toast: (message: string) => void): void {
  installNotes(controller, tools, toast);
  installImages(controller, tools, toast);
  installObjectActions(controller, tools);
}
