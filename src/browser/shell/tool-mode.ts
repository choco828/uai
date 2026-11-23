import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import type { InstructionsPanel } from "./instructions-panel.js";
import { BucketPalette } from "./bucket-palette.js";
import type { CanvasTool } from "./canvas/canvas-tools.js";

export type ToolMode = "normal" | "select" | "bucket";

export class ToolModeController {
  private mode: ToolMode = "normal";
  private palette: BucketPalette;

  constructor(private readonly panel: InstructionsPanel, private readonly sendTo: (pane: PaneName, message: UaiMessage) => void,
    private readonly onToolEnter?: (pane: PaneName) => void,
    private readonly getEnteredCardId?: () => string | null,
    private readonly getCanvasTool: () => CanvasTool = () => "pointer") {
    this.palette = new BucketPalette(sendTo);
    document.querySelector("#object-mode")?.addEventListener("click", () => this.enter("normal"));
    document.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      if (event.key.toLowerCase() === "v") this.enter("normal");
    });
    this.bind("select", "r");
    this.bind("bucket", "b");
    document.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      if (event.key === "Escape") this.enter("normal");
    });
  }

  isActive(): boolean { return this.mode !== "normal"; }

  /** 選択ツールに戻す(窓から出たときなど) */
  reset(): void { if (this.mode !== "normal") this.enter("normal"); }

  canvasToolChanged(): void {
    this.sendTo("before", { source: "uai", type: "setMode", pane: "before", mode: this.modeForCanvasTool() });
    this.sendTo("after", { source: "uai", type: "setMode", pane: "after", mode: this.modeForCanvasTool() });
    this.sendToCards({ source: "uai", type: "setMode", pane: "after", mode: this.modeForCanvasTool() });
  }

  restore(pane: PaneName): void {
    this.sendTo(pane, { source: "uai", type: "setMode", pane, mode: this.modeForCanvasTool() });
  }

  restoreCard(card: string): void {
    const frame = document.querySelector<HTMLIFrameElement>(`.canvas-card[data-object="${CSS.escape(card)}"] iframe`);
    frame?.contentWindow?.postMessage({ source: "uai", type: "setMode", pane: "after", mode: this.modeForCanvasTool() }, location.origin);
  }

  /** カードには覆いがあり、操作を受けるのは入っているカードだけなので、全カードに同じモードを送る(出たカードにモードが残らないように) */
  private sendToCards(message: UaiMessage): void {
    document.querySelectorAll<HTMLIFrameElement>(".canvas-card iframe").forEach((frame) => frame.contentWindow?.postMessage(message, location.origin));
  }

  handleSelection(pane: PaneName, path: string, rect: [number, number, number, number], elements: import("../../shared/describe.js").ElementInfo[]): void {
    this.panel.setSelection(pane, path, rect, elements);
  }

  handleCancel(pane: PaneName): void {
    if (this.mode === "select") this.enter("normal");
  }

  private bind(mode: Exclude<ToolMode, "normal">, key: string): void {
    document.querySelector(`#${mode}-mode`)?.addEventListener("click", () => this.enter(this.mode === mode ? "normal" : mode));
    document.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      if (event.key.toLowerCase() === key) this.enter(this.mode === mode ? "normal" : mode);
    });
  }

  private enter(next: ToolMode): void {
    this.mode = next;
    document.querySelector("#object-mode")?.setAttribute("aria-pressed", String(next === "normal"));
    for (const mode of ["select", "bucket"] as const) {
      document.querySelector(`#${mode}-mode`)?.setAttribute("aria-pressed", String(mode === next));
    }
    this.palette.show(next === "bucket");
    if (next === "bucket") this.sendPaletteConfig();
    if (next === "normal") this.panel.cancelDraft();
    if (next !== "normal") this.onToolEnter?.("after");
    const effective = this.modeForCanvasTool();
    this.sendTo("before", { source: "uai", type: "setMode", pane: "before", mode: effective });
    this.sendTo("after", { source: "uai", type: "setMode", pane: "after", mode: effective });
    this.sendToCards({ source: "uai", type: "setMode", pane: "after", mode: effective });
  }

  private modeForCanvasTool(): "normal" | "select" | "bucket" | "move" {
    return this.mode === "normal" && this.getCanvasTool() === "pointer" ? "move" : this.mode;
  }

  private sendPaletteConfig(): void {
    const color = (document.querySelector("#bucket-color") as HTMLInputElement).value;
    const property = (document.querySelector("#bucket-property") as HTMLSelectElement).value as "background-color" | "color" | "border-color";
    const scope = (document.querySelector("#bucket-scope") as HTMLSelectElement).value as "element" | "token";
    const eyedropper = (document.querySelector("#bucket-eyedropper") as HTMLButtonElement).getAttribute("aria-pressed") === "true";
    for (const pane of ["before", "after"] as const) {
      this.sendTo(pane, { source: "uai", type: "bucketConfig", pane, color, property, scope, eyedropper });
    }
    this.sendToCards({ source: "uai", type: "bucketConfig", pane: "after", color, property, scope, eyedropper });
  }
}
