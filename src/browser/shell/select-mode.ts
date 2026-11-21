import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import type { ElementInfo } from "../../shared/describe.js";
import type { InstructionsPanel } from "./instructions-panel.js";

export class SelectMode {
  private active = false;

  constructor(private readonly panel: InstructionsPanel, private readonly sendTo: (pane: PaneName, message: UaiMessage) => void) {
    document.querySelector("#select-mode")?.addEventListener("click", () => this.toggle());
    document.addEventListener("keydown", (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
      if (event.key.toLowerCase() === "r") this.enter();
      if (event.key === "Escape") this.exit();
    });
  }

  isActive(): boolean { return this.active; }

  toggle(): void { this.active ? this.exit() : this.enter(); }

  enter(): void {
    this.active = true;
    const button = document.querySelector("#select-mode") as HTMLButtonElement;
    button.setAttribute("aria-pressed", "true");
    this.sendBoth({ source: "uai", type: "setMode", pane: "before", mode: "select" }, { source: "uai", type: "setMode", pane: "after", mode: "select" });
  }

  exit(): void {
    this.active = false;
    const button = document.querySelector("#select-mode") as HTMLButtonElement;
    button.setAttribute("aria-pressed", "false");
    this.panel.cancelDraft();
    this.sendBoth({ source: "uai", type: "setMode", pane: "before", mode: "normal" }, { source: "uai", type: "setMode", pane: "after", mode: "normal" });
  }

  restore(pane: PaneName): void {
    if (this.active) this.sendTo(pane, { source: "uai", type: "setMode", pane, mode: "select" });
  }

  handleSelection(pane: PaneName, path: string, rect: [number, number, number, number], elements: ElementInfo[]): void {
    this.panel.setSelection(pane, path, rect, elements);
  }

  handleCancel(pane: PaneName): void {
    if (this.active) this.exit();
  }

  private sendBoth(before: UaiMessage, after: UaiMessage): void {
    this.sendTo("before", before);
    this.sendTo("after", after);
  }
}
