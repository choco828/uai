import type { SyncEvent, PaneName, UaiMessage } from "../../shared/protocol.js";
import { isUaiMessage } from "../../shared/protocol.js";

export class SyncRelay {
  private syncEnabled = true;
  constructor() {}

  setEnabled(enabled: boolean): void { this.syncEnabled = enabled; }

  handle(message: UaiMessage, sendTo: (pane: PaneName, message: UaiMessage) => void): void {
    if (!this.syncEnabled) return;
    if (message.type === "event") {
      const target = message.pane === "before" ? "after" : "before";
      sendTo(target, { source: "uai", type: "replay", pane: target, event: message.event });
    }
  }
}
