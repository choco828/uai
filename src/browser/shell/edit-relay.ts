import type { ElementInfo } from "../../shared/describe.js";
import type { Edit } from "../../shared/edits.js";
import type { PaneName, UaiMessage } from "../../shared/protocol.js";
import type { Instruction } from "../../core/instructions.js";
import type { EditRequestBody } from "../../shared/operation-history.js";

export class EditRelay {
  constructor(private readonly sendTo: (pane: PaneName, message: UaiMessage) => void, private readonly toast: (message: string) => void,
    private readonly getDevice: (pane: PaneName) => string) {}

  async postEdit(pane: PaneName, path: string, edit: Edit, elements: ElementInfo[], screen?: string): Promise<{ instruction: Instruction; body: EditRequestBody } | null> {
    const rect = elements[0]?.box || [0, 0, 0, 0];
    const device = this.getDevice(pane);
    try {
      const body: EditRequestBody = { comment: "", pane, screen: screen || path, device, rect, elements, edit };
      const response = await fetch("/api/instructions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) throw new Error();
      return { instruction: await response.json() as Instruction, body };
    } catch {
      this.toast("仮の変更を保存できませんでした");
      return null;
    }
  }

  async applyOnReady(pane: PaneName, path: string): Promise<void> {
    if (pane !== "after") return;
    try {
      const response = await fetch("/api/instructions?status=pending");
      if (!response.ok) throw new Error();
      const pending = await response.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
      const edits = pending
        .filter((item) => item.pane === "after" && item.screen === path && item.edit)
        .map((item) => item.edit as Edit);
      if (edits.length) this.sendTo("after", { source: "uai", type: "applyEdits", pane: "after", edits });
    } catch {
      this.toast("仮の変更を取得できませんでした");
    }
  }

  async applyOnCardReady(card: string): Promise<void> {
      try {
        const response = await fetch("/api/instructions?status=pending");
        if (!response.ok) throw new Error();
        const pending = await response.json() as Array<{ status: string; pane: PaneName; screen: string; edit?: Edit }>;
        const edits = pending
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
