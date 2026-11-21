import type { CaptureDiff, CollectedState } from "../../shared/eval-diff.js";

export interface MissingElement { step: number; pane: "before" | "after"; id: string }
export interface CaptureReport {
  name: string; before: CollectedState; after: CollectedState; diff: CaptureDiff;
  images: { before: string; after: string; cropBefore?: string; cropAfter?: string };
}
export interface Report {
  id: string; scenario: string; createdAt: string; device: string; level: 0 | 1 | 2;
  captures: CaptureReport[]; missing: MissingElement[]; timedOut: boolean;
}
