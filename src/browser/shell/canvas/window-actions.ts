import type { PaneName } from "../../../shared/protocol.js";
import { confirmPopover, type MenuItem } from "./popup.js";

const SIDE_NAME: Record<PaneName, string> = { before: "変更前", after: "変更後" };

export function adoptMessage(pane: PaneName, trials?: Readonly<Record<string, string>>): string {
  const other = pane === "before" ? "after" : "before";
  const trialText = pane === "after" && trials && Object.keys(trials).length
    ? `仮当て中の案(${Object.entries(trials).map(([board, letter]) => `${board} の ${letter}`).join("、")})もモックに保存してからデザインを確定します。`
    : "";
  return `${trialText}${SIDE_NAME[pane]}でデザインを確定します。${SIDE_NAME[other]}の中身は${SIDE_NAME[pane]}で置き換わります(元の中身は .uai/backups に退避します)。`;
}

export function confirmAdopt(pane: PaneName, toast: (message: string) => void, trials?: Readonly<Record<string, string>>, beforeAdopt?: () => Promise<void>): void {
  confirmPopover(adoptMessage(pane, trials), "確定する", () => { void (async () => { if (beforeAdopt) await beforeAdopt(); await adopt(pane, toast); })(); });
}

async function adopt(pane: PaneName, toast: (message: string) => void): Promise<void> {
  try {
    const response = await fetch("/api/adopt", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ side: pane }) });
    const value = await response.json() as { ok?: boolean; queued?: boolean; gitError?: string; error?: string };
    if (!response.ok || !value.ok) throw new Error(value.error || "デザインを確定できませんでした");
    const base = value.queued
      ? `${SIDE_NAME[pane]}でデザインを確定しました(本体反映待ちに追加)`
      : `${SIDE_NAME[pane]}でデザインを確定しました(本体反映待ちに積む変更はありません)`;
    toast(value.gitError ? `${base}。git のコミットに失敗しました: ${value.gitError}` : base);
  } catch (cause) {
    toast(cause instanceof Error ? cause.message : "デザインを確定できませんでした");
  }
}

export async function copyAfterToBefore(toast: (message: string) => void): Promise<void> {
  try {
    const response = await fetch("/api/copy-to-before", { method: "POST" });
    const value = await response.json() as { ok?: boolean; error?: string };
    if (!response.ok || !value.ok) throw new Error(value.error || "変更後を変更前にコピーできませんでした");
    toast("変更後を変更前にコピーしました");
  } catch (cause) {
    toast(cause instanceof Error ? cause.message : "変更後を変更前にコピーできませんでした");
  }
}

export interface WindowMenuHandlers {
  adopt(): void;
  copyAfterToBefore(): void;
  saveCheckpoint?(): void;
  deleteCheckpoint?(): void;
  layer(action: "forward" | "backward" | "front" | "back"): void;
  toggleLock(): void;
  hide(): void;
  trials?: Readonly<Record<string, string>>;
  applyTrials?: () => void;
  adoptAfterTrials?: () => void;
}

export function windowMenuItems(pane: PaneName, locked: boolean, handlers: WindowMenuHandlers): MenuItem[] {
  const items: MenuItem[] = [
    { label: "この画面でデザイン確定", action: pane === "after" && handlers.trials && Object.keys(handlers.trials).length ? handlers.adoptAfterTrials || handlers.adopt : handlers.adopt }
  ];
  if (pane === "after" && handlers.trials && Object.keys(handlers.trials).length) {
    items.push({ label: "仮当て中の案をモックに保存", action: handlers.applyTrials || (() => undefined) });
  }
  if (handlers.saveCheckpoint) items.push({ label: "チェックポイントを保存", action: handlers.saveCheckpoint });
  if (pane === "before" && handlers.deleteCheckpoint) items.push({ label: "選択中のチェックポイントを削除", danger: true, action: handlers.deleteCheckpoint });
  if (pane === "before") items.push({ label: "変更後の内容をここにコピー", action: handlers.copyAfterToBefore });
  return [
    ...items,
    { label: "前面へ", key: "Ctrl+]", action: () => handlers.layer("forward"), separatorBefore: true },
    { label: "背面へ", key: "Ctrl+[", action: () => handlers.layer("backward") },
    { label: "最前面へ", key: "Ctrl+Shift+]", action: () => handlers.layer("front") },
    { label: "最背面へ", key: "Ctrl+Shift+[", action: () => handlers.layer("back") },
    { label: locked ? "ロックを解除" : "ロック", action: handlers.toggleLock, separatorBefore: true },
    { label: "非表示", action: handlers.hide }
  ];
}
