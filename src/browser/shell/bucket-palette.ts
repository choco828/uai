import { decorateIcons } from "./icons.js";
import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";

export class BucketPalette {
  private color = "#ff0000";
  private property: "background-color" | "color" | "border-color" = "background-color";
  private scope: "element" | "token" = "element";
  private eyedropper = false;

  constructor(private readonly sendTo: (pane: PaneName, message: UaiMessage) => void) {
    this.render();
    this.bind();
    window.addEventListener("message", (message: MessageEvent) => {
      if (!isUaiMessage(message.data)) return;
      if (message.data.type === "tokens" && message.data.pane === "after") this.renderSwatches(message.data.tokens);
      if (message.data.type === "eyedrop") {
        this.color = message.data.color;
        (document.querySelector("#bucket-color") as HTMLInputElement).value = this.color;
        this.eyedropper = false;
        (document.querySelector("#bucket-eyedropper") as HTMLButtonElement).setAttribute("aria-pressed", "false");
        this.sendConfig();
      }
    });
  }

  show(active: boolean): void {
    const palette = document.querySelector("#bucket-palette") as HTMLElement;
    palette.hidden = !active;
  }

  private render(): void {
    const palette = document.querySelector("#bucket-palette") as HTMLElement;
    palette.innerHTML = `
      <input type="color" id="bucket-color" value="${this.color}" aria-label="色">
      <div id="bucket-swatches" class="bucket-swatches"></div>
      <select id="bucket-property" aria-label="対象のプロパティ"><option value="background-color">背景</option><option value="color">文字</option><option value="border-color">枠線</option></select>
      <select id="bucket-scope" aria-label="塗る範囲"><option value="element">要素</option><option value="token">トークン</option></select>
      <button id="bucket-eyedropper" type="button" aria-pressed="false" data-icon="dropper" data-tip="スポイト(画面から色を取る)"></button>`;
    decorateIcons(palette);
  }

  private bind(): void {
    (document.querySelector("#bucket-color") as HTMLInputElement).addEventListener("input", (event) => {
      this.color = (event.target as HTMLInputElement).value;
      this.sendConfig();
    });
    (document.querySelector("#bucket-property") as HTMLSelectElement).addEventListener("change", (event) => {
      this.property = (event.target as HTMLSelectElement).value as typeof this.property;
      this.sendConfig();
    });
    (document.querySelector("#bucket-scope") as HTMLSelectElement).addEventListener("change", (event) => {
      this.scope = (event.target as HTMLSelectElement).value as typeof this.scope;
      this.sendConfig();
    });
    (document.querySelector("#bucket-eyedropper") as HTMLButtonElement).addEventListener("click", (event) => {
      this.eyedropper = !this.eyedropper;
      (event.currentTarget as HTMLButtonElement).setAttribute("aria-pressed", String(this.eyedropper));
      this.sendConfig();
    });
  }

  private sendConfig(): void {
    const message = { source: "uai" as const, type: "bucketConfig" as const, pane: "after" as const, color: this.color, property: this.property, scope: this.scope, eyedropper: this.eyedropper };
    this.sendTo("before", { ...message, pane: "before" });
    this.sendTo("after", message);
  }

  private renderSwatches(tokens: Array<{ name: string; value: string }>): void {
    const host = document.querySelector("#bucket-swatches") as HTMLElement;
    host.replaceChildren();
    for (const token of tokens) {
      const button = document.createElement("button");
      button.type = "button";
      button.title = token.name;
      button.style.background = token.value;
      button.addEventListener("click", () => {
        this.color = token.value.startsWith("#") ? token.value : rgbToHex(token.value);
        (document.querySelector("#bucket-color") as HTMLInputElement).value = this.color;
        this.sendConfig();
      });
      host.append(button);
    }
  }
}

function rgbToHex(value: string): string {
  const match = value.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return "#000000";
  return `#${match.slice(1).map((item) => Number(item).toString(16).padStart(2, "0")).join("")}`;
}
