import { setBadge, setIcon } from "./icons.js";
interface QueueItem {
  id: string;
  summary?: string;
  adoptedAt: string;
  files?: Array<{ path: string; status: "added" | "modified" | "removed" }>;
}

export class PortBadge {
  private items: QueueItem[] = [];
  private readonly button: HTMLButtonElement;
  private readonly popover: HTMLElement;

  constructor(private readonly onError: (message: string) => void) {
    this.button = document.createElement("button");
    this.button.id = "port-queue-count";
    this.button.type = "button";
    setIcon(this.button, "box", "本体反映待ち(確定したデザインを本アプリへ入れる一覧)");
    setBadge(this.button, 0);
    this.popover = document.createElement("aside");
    this.popover.id = "port-queue-popover";
    this.popover.className = "port-queue-popover";
    this.popover.hidden = true;
    (document.querySelector("#toolbar-queue") || document.querySelector("#toolbar"))?.append(this.button);
    document.body.append(this.popover);
    this.button.addEventListener("click", () => { void this.toggle(); });
    document.addEventListener("pointerdown", (event) => {
      if (!this.popover.contains(event.target as Node) && event.target !== this.button) this.popover.hidden = true;
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") this.popover.hidden = true; });
    void this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      const response = await fetch("/api/port-queue");
      if (!response.ok) throw new Error();
      this.items = await response.json() as QueueItem[];
      setBadge(this.button, this.items.length);
      if (!this.popover.hidden) this.render();
    } catch { this.onError("本体反映待ちを取得できませんでした"); }
  }

  private async toggle(): Promise<void> {
    if (!this.popover.hidden) { this.popover.hidden = true; return; }
    await this.refresh();
    this.render();
    this.popover.hidden = false;
  }

  private render(): void {
    this.popover.replaceChildren();
    const heading = document.createElement("h2");
    heading.textContent = "本体反映待ち";
    this.popover.append(heading);
    if (!this.items.length) {
      const empty = document.createElement("p"); empty.textContent = "本体への反映待ちはありません"; this.popover.append(empty); return;
    }
    for (const item of this.items) this.popover.append(this.itemElement(item));
  }

  private itemElement(item: QueueItem): HTMLElement {
    const section = document.createElement("section"); section.className = "port-queue-item";
    const summary = document.createElement("h3"); summary.textContent = item.summary || `デザイン確定 ${item.adoptedAt}`; section.append(summary);
    const files = document.createElement("ul");
    for (const file of item.files || []) {
      const row = document.createElement("li"); row.textContent = `${file.path} · ${statusLabel(file.status)}`; files.append(row);
    }
    if (!files.childElementCount) {
      const row = document.createElement("li"); row.textContent = "変更されたファイルはありません"; files.append(row);
    }
    section.append(files);
    return section;
  }
}

function statusLabel(status: "added" | "modified" | "removed"): string {
  if (status === "added") return "追加";
  if (status === "removed") return "削除";
  return "変更";
}
