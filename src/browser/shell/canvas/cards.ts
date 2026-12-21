import type { UaiMessage } from "../../../shared/protocol.js";
import { addObject, findObject, removeObjects, setTrial, type CanvasObject } from "../../../shared/canvas-model.js";
import type { CanvasController } from "./canvas-controller.js";
import { confirmPopover, showContextMenu, promptPopover, type MenuItem } from "./popup.js";
import { applyLayerAction } from "./canvas-input.js";
import { setLocked, setVisible } from "../../../shared/canvas-model.js";
import { buildCardRequestText } from "../../../shared/card-request.js";
import { isTyping } from "./canvas-tools.js";

export interface BoardInfo {
  name: string;
  target: string;
  screen: string;
  width: number;
  height: number;
  createdAt: string;
  nextIndex: number;
  appliedLetter?: string;
  variants: Array<{ letter: string; model: string; effort: string; createdAt: string; updatedAt?: string; adopted: boolean }>;
}

export function cardIdOfWindow(source: MessageEventSource | null): string | undefined {
  if (!source) return undefined;
  for (const frame of Array.from(document.querySelectorAll<HTMLIFrameElement>(".canvas-card iframe"))) {
    if (frame.contentWindow === source) return frame.closest<HTMLElement>(".canvas-card")?.dataset.object;
  }
  return undefined;
}

export class BoardCards {
  private boards: BoardInfo[] = [];
  private cardSizes = new Map<string, { width: number; height: number }>();
  private previousTrials: Record<string, string> = {};
  private refreshTimer: number | undefined;
  private cardInstructionCounts = new Map<string, number>();

  constructor(private readonly controller: CanvasController, private readonly sendTo: (pane: "after", message: UaiMessage) => void,
    private readonly toast: (message: string) => void) {}

  async start(): Promise<void> {
    document.addEventListener("keydown", (event) => this.onKeyDown(event));
    await this.refresh();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target) || this.controller.entered) return;
    if (document.querySelector(".confirm-popover, .context-menu")) return;
    const targets = this.selectedVariants();
    if (targets.length) {
      event.preventDefault();
      this.confirmDeleteVariants(targets, this.hasSelectedOriginal());
      return;
    }
    if (this.hasSelectedOriginal() && this.controller.selected.every((id) => id.startsWith("card:"))) {
      event.preventDefault();
      this.toast("原案はお題の本体です。お題ごと削除する場合は右クリックメニューから実行してください");
    }
  }

  private selectedVariants(): Array<{ id: string; board: string; letter: string }> {
    const result: Array<{ id: string; board: string; letter: string }> = [];
    for (const id of this.controller.selected) {
      const object = findObject(this.controller.state, id);
      if (!object || object.kind !== "card") continue;
      const board = typeof object.board === "string" ? object.board : "";
      const letter = typeof object.letter === "string" ? object.letter : "";
      if (!board || !letter || letter === "original") continue;
      result.push({ id, board, letter });
    }
    return result;
  }

  private hasSelectedOriginal(): boolean {
    return this.controller.selected.some((id) => {
      const object = findObject(this.controller.state, id);
      return object?.kind === "card" && object.letter === "original";
    });
  }

  refreshSoon(): void {
    window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => { void this.refresh(); }, 50);
  }

  async refresh(): Promise<void> {
    try {
      const [boardsResponse, instructionsResponse] = await Promise.all([fetch("/api/boards"), fetch("/api/instructions")]);
      if (!boardsResponse.ok || !instructionsResponse.ok) throw new Error("お題一覧を取得できませんでした");
      this.boards = await boardsResponse.json() as BoardInfo[];
      const instructions = await instructionsResponse.json() as Array<{ status: string; screen: string }>;
      this.cardInstructionCounts.clear();
      for (const instruction of instructions) {
        if (!instruction.screen.startsWith("card:") || instruction.status !== "pending") continue;
        this.cardInstructionCounts.set(instruction.screen, (this.cardInstructionCounts.get(instruction.screen) || 0) + 1);
      }
      this.syncObjects();
      this.syncTrials();
      this.render();
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "お題一覧を取得できませんでした");
    }
  }

  resendTrials(): void {
    this.previousTrials = {};
    this.syncTrials();
  }

  handleCardReady(card: string): void {
    const frame = document.querySelector<HTMLIFrameElement>(`.canvas-card[data-object="${CSS.escape(card)}"] iframe`);
    if (frame) frame.dataset.ready = "true";
  }

  reloadCard(card: string): void {
    const frame = document.querySelector<HTMLIFrameElement>(`.canvas-card[data-object="${CSS.escape(card)}"] iframe`);
    if (!frame) return;
    const url = new URL(frame.src, location.origin);
    url.searchParams.set("uai", String(Date.now()));
    delete frame.dataset.ready;
    frame.src = `${url.pathname}${url.search}`;
  }

  handleCardSize(card: string, width: number, height: number): void {
    this.cardSizes.set(card, { width, height });
    const id = card.replace(/^card:/, "card:");
    const object = findObject(this.controller.state, id);
    if (!object) return;
    let next = { ...this.controller.state };
    // 外形 = 中身 + 見出し(28px) + 枠線(上下左右 1px)
    const nextObject = { ...object, width: Math.ceil(width) + 2, height: Math.ceil(height) + 28 + 2 };
    const objects = next.objects.map((item) => item.id === id ? nextObject : item);
    next = { ...next, objects };
    this.controller.preview(next);
  }

  handleTryFailed(board: string): void {
    this.toast("対象の要素が見つかりません");
    this.controller.apply(setTrial(this.controller.state, board, null));
  }

  syncTrials(): void {
    const current = this.controller.state.trials || {};
    for (const board of new Set([...Object.keys(this.previousTrials), ...Object.keys(current)])) {
      if (this.previousTrials[board] === current[board]) continue;
      const letter = current[board];
      if (!letter || letter === "original") {
        this.sendTo("after", { source: "uai", type: "untryPart", pane: "after", board });
      } else {
        void this.tryBoard(board, letter);
      }
    }
    this.previousTrials = { ...current };
  }

  trials(): Readonly<Record<string, string>> { return this.controller.state.trials || {}; }

  private async tryBoard(board: string, letter: string): Promise<void> {
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(board)}/parts/${encodeURIComponent(letter)}`);
      const part = await response.json() as { html: string; css: string; js: string; error?: string };
      if (!response.ok) throw new Error(part.error || "案を読み込めませんでした");
      const boardInfo = this.boards.find((item) => item.name === board);
      if (!boardInfo) throw new Error("お題が見つかりません");
      this.sendTo("after", { source: "uai", type: "tryPart", pane: "after", board, target: boardInfo.target, html: part.html, css: part.css, js: part.js });
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "案を試せませんでした");
      this.controller.apply(setTrial(this.controller.state, board, null));
    }
  }

  private syncObjects(): void {
    const wanted = new Set<string>();
    for (const board of this.boards) {
      wanted.add(`card:${board.name}:original`);
      for (const variant of board.variants) wanted.add(`card:${board.name}:${variant.letter}`);
    }
    const stale = this.controller.state.objects.filter((item) => item.kind === "card" && !wanted.has(item.id)).map((item) => item.id);
    let next = stale.length ? removeObjects(this.controller.state, stale) : this.controller.state;
    let trials = { ...(next.trials || {}) };
    for (const board of Object.keys(trials)) if (!this.boards.some((item) => item.name === board)) delete trials[board];
    next = { ...next, trials };
    const windowBottom = Math.max(...next.objects.filter((item) => item.kind === "window").map((item) => {
      const size = this.controller.sizeOf(item);
      return item.y + size.height * item.scale;
    }), 0);
    let y = windowBottom + 80;
    for (const board of this.boards) {
      const letters = ["original", ...board.variants.map((item) => item.letter)];
      let x = 0;
      const sizes = letters.map((letter) => {
        const id = `card:${board.name}:${letter}`;
        const current = findObject(next, id);
        const size = current ? this.controller.sizeOf(current) : { width: board.width + 2, height: board.height + 28 + 2 };
        return { letter, id, size };
      });
      const rowHeight = Math.max(...sizes.map((item) => item.size.height), board.height + 30);
      for (const item of sizes) {
        if (!findObject(next, item.id)) {
          next = addObject(next, {
            id: item.id, kind: "card", x, y, scale: 1, device: "", visible: true, locked: false,
            board: board.name, letter: item.letter, width: item.size.width, height: item.size.height
          } as CanvasObject);
        }
        x += item.size.width + 32;
      }
      y += rowHeight + 72;
    }
    if (next !== this.controller.state) this.controller.preview(next);
  }

  render(): void {
    const canvas = document.querySelector<HTMLElement>("#canvas");
    if (!canvas) return;
    for (const board of this.boards) {
      const cards = ["original", ...board.variants.map((item) => item.letter)];
      for (const letter of cards) {
        const id = `card:${board.name}:${letter}`;
        let element = canvas.querySelector<HTMLElement>(`.canvas-card[data-object="${CSS.escape(id)}"]`);
        if (!element) {
          element = this.createCard(board, letter);
          canvas.append(element);
        }
        const object = findObject(this.controller.state, id);
        if (!object) continue;
        element.hidden = !object.visible;
        element.style.transform = `translate(${object.x}px, ${object.y}px) scale(${object.scale})`;
        element.style.zIndex = String(this.controller.state.objects.findIndex((item) => item.id === id) + 1);
        element.classList.toggle("selected", this.controller.selected.includes(id));
        element.classList.toggle("locked", object.locked);
        element.classList.toggle("entered", this.controller.entered === id);
        element.classList.toggle("dimmed", Boolean(this.controller.entered && this.controller.entered !== id));
        const trial = (this.controller.state.trials || {})[board.name];
        this.refreshCard(element, board, letter, trial === letter);
        element.classList.toggle("trial", trial === letter);
        const button = element.querySelector<HTMLButtonElement>(".card-trial");
        if (button) button.setAttribute("aria-pressed", trial === letter ? "true" : "false");
      }
    }
    for (const element of Array.from(canvas.querySelectorAll<HTMLElement>(".canvas-card"))) {
      const id = element.dataset.object;
      if (id && !findObject(this.controller.state, id)) element.remove();
    }
  }

  /** AI が案を直したら読み込み直し、見出しの表示と iframe の大きさを今の値にそろえる */
  private refreshCard(element: HTMLElement, board: BoardInfo, letter: string, trying: boolean): void {
    const variant = board.variants.find((item) => item.letter === letter);
    const version = variant ? variant.updatedAt ?? variant.createdAt : board.createdAt;
    const iframe = element.querySelector<HTMLIFrameElement>("iframe");
    if (element.dataset.version && element.dataset.version !== version) {
      if (iframe) iframe.src = `/card/${encodeURIComponent(board.name)}/${encodeURIComponent(letter)}/?v=${Date.now()}`;
      if (trying) {
        delete this.previousTrials[board.name];
        this.syncTrials();
      }
    }
    element.dataset.version = version;
    const meta = element.querySelector<HTMLElement>(".card-meta");
    if (meta && variant) meta.textContent = `${variant.model} · ${variant.effort}`;
    element.querySelector(".card-applied")?.toggleAttribute("hidden", Boolean(variant?.adopted) || board.appliedLetter !== letter);
    element.querySelector(".card-adopted")?.toggleAttribute("hidden", !variant?.adopted);
    const trialButton = element.querySelector<HTMLButtonElement>(".card-trial");
    if (trialButton) trialButton.textContent = trying ? "仮当て中" : "仮当て";
    const size = this.cardSizes.get(element.dataset.object ?? "");
    if (iframe && size) {
      iframe.width = String(Math.ceil(size.width));
      iframe.height = String(Math.ceil(size.height));
      iframe.style.width = `${Math.ceil(size.width)}px`;
      iframe.style.height = `${Math.ceil(size.height)}px`;
    }
  }

  private createCard(board: BoardInfo, letter: string): HTMLElement {
    const id = `card:${board.name}:${letter}`;
    const card = document.createElement("section");
    card.className = letter === "original" ? "canvas-card is-original" : "canvas-card";
    card.dataset.object = id;
    card.setAttribute("aria-label", `${board.name} ${letter === "original" ? "原案" : letter}`);
    const heading = document.createElement("h2");
    heading.className = "card-heading";
    const left = document.createElement("span");
    left.className = "card-title";
    if (letter === "original") {
      const boardName = document.createElement("strong");
      boardName.textContent = board.name;
      const badge = document.createElement("span");
      badge.className = "card-original-badge";
      badge.textContent = "原案";
      left.append(boardName, badge);
    } else left.textContent = letter;
    heading.append(left);
    const variant = board.variants.find((item) => item.letter === letter);
    if (variant) {
      const meta = document.createElement("button");
      meta.type = "button";
      meta.className = "card-meta";
      meta.textContent = `${variant.model} · ${variant.effort}`;
      meta.addEventListener("click", (event) => {
        event.stopPropagation();
        this.editMeta(board.name, variant);
      });
      heading.append(meta);
      const applied = document.createElement("span");
      applied.className = "card-applied";
      applied.textContent = "モック反映済";
      applied.hidden = variant.adopted || board.appliedLetter !== letter;
      heading.append(applied);
      const adopted = document.createElement("span");
      adopted.className = "card-adopted";
      adopted.textContent = "確定";
      adopted.hidden = !variant.adopted;
      heading.append(adopted);
    }
    const trial = document.createElement("button");
    trial.type = "button";
    trial.className = "card-trial";
    trial.textContent = "仮当て";
    trial.addEventListener("click", (event) => {
      event.stopPropagation();
      const current = (this.controller.state.trials || {})[board.name];
      this.controller.apply(setTrial(this.controller.state, board.name, current === letter ? null : letter));
    });
    heading.append(trial);
    const body = document.createElement("div");
    body.className = "card-body";
    const iframe = document.createElement("iframe");
    iframe.title = `${board.name} ${letter === "original" ? "原案" : letter}`;
    iframe.src = `/card/${encodeURIComponent(board.name)}/${encodeURIComponent(letter)}/`;
    iframe.width = String(board.width);
    iframe.height = String(board.height);
    iframe.style.width = `${board.width}px`;
    iframe.style.height = `${board.height}px`;
    body.append(iframe);
    const shield = document.createElement("div");
    shield.className = "window-shield";
    body.append(shield);
    card.append(heading, body);
    for (const handle of ["nw", "ne", "sw", "se"]) {
      const item = document.createElement("i");
      item.className = "resize-handle";
      item.dataset.handle = handle;
      card.append(item);
    }
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!this.controller.selected.includes(id)) this.controller.select([id]);
      this.openCardMenu(event, board.name, letter);
    });
    return card;
  }

  private editMeta(board: string, variant: { letter: string; model: string; effort: string }): void {
    const popover = document.createElement("div");
    popover.className = "confirm-popover meta-popover";
    popover.setAttribute("role", "dialog");
    const model = document.createElement("input");
    model.value = variant.model;
    model.placeholder = "モデル名";
    const effort = document.createElement("input");
    effort.value = variant.effort;
    effort.placeholder = "エフォート";
    const actions = document.createElement("div");
    actions.className = "confirm-actions";
    const cancel = Object.assign(document.createElement("button"), { type: "button", textContent: "キャンセル" });
    const save = Object.assign(document.createElement("button"), { type: "button", textContent: "保存", className: "primary" });
    cancel.addEventListener("click", () => popover.remove());
    save.addEventListener("click", () => {
      void this.patchMeta(board, variant.letter, model.value, effort.value).finally(() => popover.remove());
    });
    actions.append(cancel, save);
    popover.append(model, effort, actions);
    document.body.append(popover);
  }

  private async patchMeta(board: string, letter: string, model: string, effort: string): Promise<void> {
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(board)}/variants/${encodeURIComponent(letter)}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: model.trim(), effort: effort.trim() })
      });
      const value = await response.json() as { error?: string };
      if (!response.ok) throw new Error(value.error || "モデル名とエフォートを保存できませんでした");
      await this.refresh();
    } catch (cause) { this.toast(cause instanceof Error ? cause.message : "保存できませんでした"); }
  }

  private openCardMenu(event: MouseEvent, boardName: string, letter: string): void {
    const board = this.boards.find((item) => item.name === boardName);
    if (!board) return;
    const id = `card:${board.name}:${letter}`;
    const object = findObject(this.controller.state, id);
    if (!object) return;
    const items: MenuItem[] = [
      { label: "この案をもとに頼む文をコピー", action: () => { void this.copyRequest(board.name, letter); } },
      { label: "前面へ", key: "Ctrl+]", action: () => applyLayerAction(this.controller, "forward") },
      { label: "背面へ", key: "Ctrl+[", action: () => applyLayerAction(this.controller, "backward") },
      { label: "最前面へ", key: "Ctrl+Shift+]", action: () => applyLayerAction(this.controller, "front") },
      { label: "最背面へ", key: "Ctrl+Shift+[", action: () => applyLayerAction(this.controller, "back") },
      { label: object.locked ? "ロックを解除" : "ロック", action: () => this.controller.apply(setLocked(this.controller.state, id, !object.locked)), separatorBefore: true },
      { label: "非表示", action: () => this.controller.apply(setVisible(this.controller.state, id, false)) }
    ];
    const selectedVariants = this.selectedVariants();
    if (selectedVariants.length >= 2) {
      items.push({
        label: `選択した ${selectedVariants.length} 件の案を削除`,
        key: "Delete",
        danger: true,
        separatorBefore: true,
        action: () => this.confirmDeleteVariants(selectedVariants, this.hasSelectedOriginal())
      });
    } else if (letter === "original") {
      const count = board.variants.length;
      if (count > 0) {
        const letters = board.variants.map((item) => item.letter).join("、");
        items.push({
          label: `お題ごとすべて削除(原案 + ${count} 件の案)`,
          danger: true,
          separatorBefore: true,
          action: () => confirmPopover(
            `お題「${board.name}」と中の案 ${count} 件(${letters})をすべて削除します。フォルダごと消え、元に戻せません。`,
            "すべて削除",
            () => { void this.deleteBoard(board.name); },
            { danger: true, requireText: board.name }
          )
        });
      } else {
        items.push({
          label: "お題を削除",
          danger: true,
          separatorBefore: true,
          action: () => confirmPopover(
            `お題「${board.name}」を削除します。フォルダごと消え、元に戻せません。`,
            "削除する",
            () => { void this.deleteBoard(board.name); },
            { danger: true }
          )
        });
      }
    } else {
      items.push({
        label: "この案を削除",
        key: "Delete",
        danger: true,
        separatorBefore: true,
        action: () => this.confirmDeleteVariants([{ id, board: board.name, letter }], false)
      });
    }
    showContextMenu(event.clientX, event.clientY, items);
  }

  private confirmDeleteVariants(targets: ReadonlyArray<{ id: string; board: string; letter: string }>, skippedOriginal: boolean): void {
    const names = targets.map((item) => `${item.board} の ${item.letter}`).join("、");
    const note = skippedOriginal ? "※ 原案は削除されません。" : "";
    const message = targets.length === 1
      ? `案(${names})を削除するとフォルダごと消えます。元に戻せません。`
      : `選択した ${targets.length} 件の案(${names})を削除するとフォルダごと消えます。元に戻せません。${note}`;
    const label = targets.length === 1 ? "削除する" : `${targets.length} 件を削除`;
    confirmPopover(message, label, () => { void this.deleteVariants(targets); }, { danger: true });
  }

  private async deleteVariants(targets: ReadonlyArray<{ id: string; board: string; letter: string }>): Promise<void> {
    let failed = 0;
    const removedIds = new Set<string>();
    for (const target of targets) {
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(target.board)}/variants/${encodeURIComponent(target.letter)}`, { method: "DELETE" });
        if (!response.ok) throw new Error();
        removedIds.add(target.id);
      } catch {
        failed += 1;
      }
    }
    if (removedIds.size) {
      this.controller.select(this.controller.selected.filter((id) => !removedIds.has(id)));
      await this.refresh();
    }
    if (failed) this.toast(`${failed} 件の案を削除できませんでした`);
    else if (removedIds.size > 1) this.toast(`${removedIds.size} 件の案を削除しました`);
  }

  private async copyRequest(board: string, letter: string): Promise<void> {
    const id = `card:${board}:${letter}`;
    const text = buildCardRequestText(board, letter, this.cardInstructionCounts.get(id) || 0);
    try {
      await navigator.clipboard.writeText(text);
      this.toast("依頼文をコピーしました");
    } catch {
      this.toast("依頼文をコピーできませんでした");
    }
  }

  private async deleteBoard(board: string): Promise<void> {
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(board)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("お題を削除できませんでした");
      await this.refresh();
    } catch (cause) { this.toast(cause instanceof Error ? cause.message : "お題を削除できませんでした"); }
  }
}
