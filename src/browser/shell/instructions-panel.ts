import { setBadge } from "./icons.js";
import type { ElementInfo } from "../../shared/describe.js";
import type { Instruction } from "../../core/instructions.js";
import { instructionsToYaml, instructionToYaml } from "../../shared/instruction-yaml.js";

export class InstructionsPanel {
  private items: Instruction[] = [];
  private draft: { pane: "before" | "after"; path: string; rect: [number, number, number, number]; elements: ElementInfo[] } | null = null;
  private open = false;
  /** 人が自分で閉じたら、バケツや移動のたびに勝手に開かない。 */
  private closedByUser = false;
  private readonly copyResetTimers = new WeakMap<HTMLButtonElement, { label: string; timer: number }>();

  constructor(private readonly toast: (message: string) => void, private readonly onDeleteDraft?: (item: Instruction) => void,
    private readonly getDevice?: (pane: "before" | "after") => string) {
    this.renderShell();
    document.querySelector("#toggle-instructions")?.addEventListener("click", () => this.toggleByUser(!this.open));
    this.refresh();
  }

  isOpen(): boolean { return this.open; }

  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    const panel = document.querySelector("#instructions-panel") as HTMLElement;
    panel.hidden = !this.open;
    document.body.classList.toggle("instructions-open", this.open);
    const button = document.querySelector("#toggle-instructions");
    button?.setAttribute("aria-expanded", String(this.open));
    if (this.open) button?.classList.remove("attention");
  }

  /** 仮の変更が増えたとき。閉じられていれば開かずに、「指示」ボタンで知らせる。 */
  reveal(): void {
    if (this.open) return;
    if (!this.closedByUser) { this.toggle(true); return; }
    document.querySelector("#toggle-instructions")?.classList.add("attention");
  }

  private toggleByUser(open: boolean): void {
    this.closedByUser = !open;
    this.toggle(open);
  }

  setSelection(pane: "before" | "after", path: string, rect: [number, number, number, number], elements: ElementInfo[]): void {
    this.draft = { pane, path, rect, elements };
    this.toggle(true);
    this.render();
    window.setTimeout(() => (document.querySelector("#instruction-comment") as HTMLTextAreaElement)?.focus(), 0);
  }

  cancelDraft(): void {
    this.draft = null;
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      const response = await fetch("/api/instructions");
      if (!response.ok) throw new Error();
      this.items = await response.json() as Instruction[];
      this.render();
    } catch {
      this.toast("モック修正を取得できませんでした");
    }
  }

  private renderShell(): void {
    const panel = document.querySelector("#instructions-panel") as HTMLElement;
    panel.innerHTML = `
      <div class="panel-header"><h2>モック修正</h2><button id="instructions-close" type="button" title="閉じる">閉じる</button></div>
      <div class="instruction-actions">
        <button id="copy-all" type="button">すべてコピー</button>
      </div>
      <div id="instruction-draft-host"></div>
      <div id="instruction-list" class="instruction-list"></div>`;
    document.querySelector("#instructions-close")?.addEventListener("click", () => this.toggleByUser(false));
    document.querySelector("#copy-all")?.addEventListener("click", (event) => { void this.copyAll(event.currentTarget as HTMLButtonElement); });
  }

  private render(): void {
    this.renderDraft();
    this.renderList();
    const count = this.items.filter((item) => item.status === "pending").length;
    const toggle = document.querySelector("#toggle-instructions") as HTMLButtonElement;
    setBadge(toggle, count);
  }

  private renderDraft(): void {
    const host = document.querySelector("#instruction-draft-host") as HTMLElement;
    if (!this.draft) { host.replaceChildren(); return; }
    host.innerHTML = `
      <div class="instruction-draft">
        <div class="instruction-elements">${this.draft.elements.map((element) => `<span class="instruction-element">${element.id ? this.escape(element.id) : this.escape(element.tag)}</span>`).join("")}</div>
        <textarea id="instruction-comment" class="instruction-comment" placeholder="コメント"></textarea>
        <div class="instruction-actions"><button id="instruction-add" type="button" disabled>追加</button><button id="instruction-cancel" type="button">取り消し</button></div>
      </div>`;
    const comment = document.querySelector("#instruction-comment") as HTMLTextAreaElement;
    const add = document.querySelector("#instruction-add") as HTMLButtonElement;
    comment.addEventListener("input", () => { add.disabled = !comment.value.trim(); });
    comment.addEventListener("keydown", (event) => {
      if (event.ctrlKey && event.key === "Enter") void this.addDraft();
    });
    add.addEventListener("click", () => { void this.addDraft(); });
    document.querySelector("#instruction-cancel")?.addEventListener("click", () => this.cancelDraft());
  }

  private async addDraft(): Promise<void> {
    if (!this.draft) return;
    const comment = (document.querySelector("#instruction-comment") as HTMLTextAreaElement).value.trim();
    if (!comment) return;
    const device = this.getDevice?.(this.draft.pane) || "pixel8";
    try {
      const response = await fetch("/api/instructions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          comment,
          pane: this.draft.pane,
          screen: this.draft.path,
          device,
          rect: this.draft.rect,
          elements: this.draft.elements
        })
      });
      if (!response.ok) throw new Error();
      this.draft = null;
      await this.refresh();
    } catch {
      this.toast("モック修正を追加できませんでした");
    }
  }

  private renderList(): void {
    const list = document.querySelector("#instruction-list") as HTMLElement;
    list.replaceChildren();
    for (const item of this.items) list.append(this.createRow(item));
  }

  private createRow(item: Instruction): HTMLElement {
    const row = document.createElement("div");
    row.className = "instruction-row";
    row.dataset.instructionId = item.id;
    const label = this.statusLabel(item.status);
    row.innerHTML = `
      <div class="instruction-row-header"><span class="status-badge status-${item.status}">${label}</span><span class="instruction-comment-text"></span></div>
      <div class="instruction-screen">${this.escape(item.screen)} · 要素 ${item.elements.length}件</div>
      <div class="instruction-row-actions"><button data-action="yaml" type="button">YAML</button><button data-action="copy" type="button">コピー</button>${item.status === "pending" ? '<button data-action="delete" type="button">削除</button>' : ""}</div>
      <pre class="instruction-yaml" hidden></pre>`;
    row.querySelector(".instruction-comment-text")!.textContent = item.comment;
    row.addEventListener("mouseenter", () => this.highlightItem(item));
    row.addEventListener("mouseleave", () => this.clearHighlight(item));
    row.querySelector('[data-action="yaml"]')?.addEventListener("click", () => {
      const yaml = row.querySelector(".instruction-yaml") as HTMLElement;
      yaml.hidden = !yaml.hidden;
      yaml.textContent = instructionToYaml(item);
    });
    row.querySelector('[data-action="copy"]')?.addEventListener("click", (event) => {
      void this.copy(instructionToYaml(item), "コピーしました", event.currentTarget as HTMLButtonElement);
    });
    row.querySelector('[data-action="delete"]')?.addEventListener("click", () => { void this.deleteItem(item); });
    return row;
  }

  private highlightItem(item: Instruction): void {
    const frame = this.frameFor(item);
    if (!frame) return;
    frame.contentWindow?.postMessage({ source: "uai", type: "highlight", pane: item.pane, ids: item.elements.map((element) => element.id).filter((id): id is string => Boolean(id)) }, location.origin);
  }

  private clearHighlight(item: Instruction): void {
    const frame = this.frameFor(item);
    if (!frame) return;
    frame.contentWindow?.postMessage({ source: "uai", type: "clearHighlight", pane: item.pane }, location.origin);
  }

  private async copyAll(button?: HTMLButtonElement): Promise<void> {
    if (!this.items.length) {
      this.toast("コピーする項目がありません");
      return;
    }
    await this.copy(instructionsToYaml(this.items), "すべてコピーしました", button);
  }

  private async copy(text: string, doneMessage = "コピーしました", button?: HTMLButtonElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.toast(doneMessage);
      if (button) this.flashCopied(button);
    } catch {
      this.toast("コピーできませんでした");
    }
  }

  private flashCopied(button: HTMLButtonElement): void {
    const existing = this.copyResetTimers.get(button);
    const label = existing ? existing.label : (button.textContent || "");
    if (existing) window.clearTimeout(existing.timer);
    button.textContent = "コピーしました";
    const timer = window.setTimeout(() => {
      button.textContent = label;
      this.copyResetTimers.delete(button);
    }, 1500);
    this.copyResetTimers.set(button, { label, timer });
  }

  private async deleteItem(item: Instruction): Promise<void> {
    try {
      const response = await fetch(`/api/instructions/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      await this.refresh();
      this.onDeleteDraft?.(item);
    } catch {
      this.toast("モック修正を削除できませんでした");
    }
  }

  private statusLabel(status: Instruction["status"]): string {
    return { pending: "未対応", in_progress: "対応中", done: "対応済み", adopted: "確定", rejected: "却下" }[status];
  }

  private frameFor(item: Instruction): HTMLIFrameElement | null {
    if (item.screen.startsWith("card:")) return document.querySelector(`.canvas-card[data-object="${CSS.escape(item.screen)}"] iframe`);
    return document.querySelector(`#${item.pane}-frame`);
  }

  private escape(value: string): string {
    const span = document.createElement("span");
    span.textContent = value;
    return span.innerHTML;
  }
}
