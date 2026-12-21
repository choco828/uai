import type { PaneName } from "../../../shared/protocol.js";
import { confirmPopover, promptPopover } from "./popup.js";

export interface CheckpointItem {
  id: string;
  name: string;
  createdAt: string;
  source: "initial" | "adopt" | "manual";
}

export interface CheckpointsStateApi {
  activeBeforeId: string | null;
  items: CheckpointItem[];
}

export class CheckpointsUi {
  private state: CheckpointsStateApi = { activeBeforeId: null, items: [] };

  constructor(private readonly toast: (message: string) => void) {}

  install(): void {
    const select = document.querySelector<HTMLSelectElement>("#before-checkpoint");
    const delButton = document.querySelector<HTMLButtonElement>("#before-checkpoint-delete");
    const saveButton = document.querySelector<HTMLButtonElement>("#save-checkpoint");

    for (const control of [select, delButton, saveButton] as Array<HTMLElement | null>) {
      if (!control) continue;
      control.addEventListener("pointerdown", (event: PointerEvent) => { if (event.button === 0) event.stopPropagation(); });
      control.addEventListener("dblclick", (event) => event.stopPropagation());
    }

    select?.addEventListener("change", () => {
      const nextId = select.value || null;
      void this.select(nextId);
    });
    delButton?.addEventListener("click", () => { this.confirmDeleteActive(); });
    saveButton?.addEventListener("click", () => { this.promptSave("after"); });
    void this.refresh();
  }

  activeItem(): CheckpointItem | undefined {
    if (!this.state.activeBeforeId) return undefined;
    return this.state.items.find((item) => item.id === this.state.activeBeforeId);
  }

  async refresh(): Promise<void> {
    try {
      const response = await fetch("/api/checkpoints");
      if (!response.ok) throw new Error();
      this.state = await response.json() as CheckpointsStateApi;
      this.render();
    } catch {
      this.toast("チェックポイント一覧を取得できませんでした");
    }
  }

  promptSave(from: PaneName): void {
    const sideLabel = from === "after" ? "変更後" : "変更前";
    promptPopover(
      `${sideLabel}のチェックポイント名(空欄なら日時で保存)`,
      "例: タブ変更前",
      (name) => { void this.create(name, from); },
      { submitLabel: "保存", allowEmpty: true }
    );
  }

  confirmDeleteActive(): void {
    const item = this.activeItem();
    if (!item) return;
    confirmPopover(
      `チェックポイント「${item.name}」を削除します。元に戻せません。`,
      "削除する",
      () => { void this.remove(item); },
      { danger: true }
    );
  }

  private render(): void {
    const select = document.querySelector<HTMLSelectElement>("#before-checkpoint");
    const delButton = document.querySelector<HTMLButtonElement>("#before-checkpoint-delete");
    const beforeWindow = document.querySelector<HTMLElement>('.canvas-window[data-window="before"]');
    if (!select) return;

    select.replaceChildren();
    select.append(new Option("現在の変更前", "", false, this.state.activeBeforeId === null));
    for (const item of this.state.items) {
      const option = new Option(item.name, item.id, false, this.state.activeBeforeId === item.id);
      select.append(option);
    }
    select.value = this.state.activeBeforeId || "";
    const active = this.activeItem();
    select.title = active ? `表示中: ${active.name}` : "表示中: 現在の変更前 (.uai/before)";
    beforeWindow?.classList.toggle("showing-checkpoint", Boolean(active));
    if (delButton) delButton.hidden = !active;
  }

  private async select(id: string | null): Promise<void> {
    try {
      const response = await fetch("/api/checkpoints/active", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id })
      });
      const value = await response.json() as CheckpointsStateApi & { error?: string };
      if (!response.ok) throw new Error(value.error || "チェックポイントを切り替えられませんでした");
      this.state = { activeBeforeId: value.activeBeforeId, items: value.items };
      this.render();
      const active = this.activeItem();
      this.toast(active ? `変更前を「${active.name}」に切り替えました` : "変更前を最新の状態に戻しました");
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "チェックポイントを切り替えられませんでした");
      this.render();
    }
  }

  private async create(name: string, from: PaneName): Promise<void> {
    try {
      const response = await fetch("/api/checkpoints", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, from })
      });
      const value = await response.json() as CheckpointItem & { error?: string };
      if (!response.ok) throw new Error(value.error || "チェックポイントを保存できませんでした");
      await this.refresh();
      this.toast(`チェックポイント「${value.name}」を保存しました`);
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "チェックポイントを保存できませんでした");
    }
  }

  private async remove(item: CheckpointItem): Promise<void> {
    try {
      const response = await fetch(`/api/checkpoints/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      const value = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !value.ok) throw new Error(value.error || "チェックポイントを削除できませんでした");
      await this.refresh();
      this.toast(`チェックポイント「${item.name}」を削除しました`);
    } catch (cause) {
      this.toast(cause instanceof Error ? cause.message : "チェックポイントを削除できませんでした");
    }
  }
}
