import type { ElementInfo } from "../../shared/describe.js";
import type { Edit } from "../../shared/edits.js";
import type { PaneName, UaiMessage } from "../../shared/protocol.js";

export class EditRelay {
  constructor(private readonly sendTo: (pane: PaneName, message: UaiMessage) => void, private readonly toast: (message: string) => void,
    private readonly getDevice: (pane: PaneName) => string) {}

  async postEdit(pane: PaneName, path: string, edit: Edit, elements: ElementInfo[], screen?: string): Promise<void> {
    const rect = elements[0]?.box || [0, 0, 0, 0];
    const device = this.getDevice(pane);
    try {
      const response = await fetch("/api/instructions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ comment: "", pane, screen: screen || path, device, rect, elements, edit })
      });
      if (!response.ok) throw new Error();
    } catch {
      this.toast("仮の変更を保存できませんでした");
    }
  }

  async applyOnReady(pane: PaneName, path: string): Promise<void> {
    if (pane !== "after") return;
    try {
      const [draftResponse, pendingResponse] = await Promise.all([
        fetch("/api/instructions?status=draft"),
        fetch("/api/instructions?status=pending")
      ]);
      if (!draftResponse.ok || !pendingResponse.ok) throw new Error();
      const draft = await draftResponse.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
      const pending = await pendingResponse.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
      const edits = [...draft, ...pending]
        .filter((item) => item.pane === "after" && item.screen === path && item.edit)
        .map((item) => item.edit as Edit);
      if (edits.length) this.sendTo("after", { source: "uai", type: "applyEdits", pane: "after", edits });
    } catch {
      this.toast("仮の変更を取得できませんでした");
    }
  }

  async applyOnCardReady(card: string): Promise<void> {
      try {
        const [draftResponse, pendingResponse] = await Promise.all([
          fetch("/api/instructions?status=draft"),
          fetch("/api/instructions?status=pending")
        ]);
        if (!draftResponse.ok || !pendingResponse.ok) throw new Error();
        const draft = await draftResponse.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
        const pending = await pendingResponse.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
        const edits = [...draft, ...pending]
          .filter((item) => item.pane === "after" && item.screen === card && item.edit)
          .map((item) => item.edit as Edit);
        if (edits.length) {
          const frame = Array.from(document.querySelectorAll<HTMLIFrameElement>(".canvas-card iframe"))
            .find((item) => item.closest<HTMLElement>(".canvas-card")?.dataset.object === card);
          frame?.contentWindow?.postMessage({ source: "uai", type: "applyEdits", pane: "after", edits } satisfies UaiMessage, location.origin);
        }
      } catch {
        this.toast("カードの仮の変更を取得できませんでした");
      }
  }
}
