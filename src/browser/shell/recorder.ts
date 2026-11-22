import { decorateIcons, setIcon } from "./icons.js";
import type { RecordEvent } from "../../shared/scenario.js";
import type { UaiMessage } from "../../shared/protocol.js";

export class Recorder {
  private recording = false;
  private events: RecordEvent[] = [];
  private startPath = "index.html";
  private device = "pixel8";
  private captures = 0;

  constructor(private readonly toast: (message: string) => void,
    private readonly getDevice?: (pane: "before" | "after") => string) { this.createControls(); }

  observe(data: UaiMessage): void {
    if (!this.recording || !("pane" in data) || data.pane !== "after") return;
    if (data.type === "navigated") {
      this.events.push({ kind: "navigated", path: data.path, t: Date.now() });
      return;
    }
    if (data.type !== "event") return;
    const event = data.event;
    if (!["click", "input", "change", "keydown"].includes(event.kind)) return;
    this.events.push({ kind: event.kind as RecordEvent["kind"], id: event.id, value: event.value, checked: event.checked, key: event.key, t: event.timestamp || Date.now() });
  }

  private createControls(): void {
    const toolbar = (document.querySelector("#toolbar-evaluation") || document.querySelector("#toolbar")) as HTMLElement;
    const host = document.createElement("div"); host.className = "record-controls";
    host.innerHTML = '<button id="record" type="button" data-icon="record" data-tip="操作を記録"></button><button id="record-capture" type="button" data-icon="camera" data-tip="ここを比べる場面にする" hidden></button><input id="record-name" aria-label="シナリオ名" placeholder="シナリオ名" hidden><button id="record-save" type="button" data-icon="save" data-tip="シナリオを保存" hidden></button>';
    toolbar.append(host);
    decorateIcons(host);
    document.querySelector("#record")?.addEventListener("click", () => this.recording ? this.stop() : this.start());
    document.querySelector("#record-capture")?.addEventListener("click", () => this.capture());
    document.querySelector("#record-save")?.addEventListener("click", () => { void this.save(); });
  }

  private start(): void {
    this.events = [];
    this.captures = 0;
    this.startPath = (document.querySelector("#after-frame") as HTMLIFrameElement).dataset.currentPath || "index.html";
    this.device = this.getDevice?.("after") || "pixel8";
    this.recording = true;
    setIcon(document.querySelector("#record") as HTMLButtonElement, "stop", "記録を止める");
    (document.querySelector("#record-capture") as HTMLButtonElement).hidden = false;
    (document.querySelector("#record-name") as HTMLInputElement).hidden = true;
    (document.querySelector("#record-save") as HTMLButtonElement).hidden = true;
  }

  private stop(): void {
    this.recording = false;
    setIcon(document.querySelector("#record") as HTMLButtonElement, "record", "操作を記録");
    (document.querySelector("#record-capture") as HTMLButtonElement).hidden = true;
    (document.querySelector("#record-name") as HTMLInputElement).hidden = false;
    (document.querySelector("#record-save") as HTMLButtonElement).hidden = false;
  }

  private capture(): void {
    this.captures += 1;
    this.events.push({ kind: "capture", name: `capture-${this.captures}`, t: Date.now() });
  }

  private async save(): Promise<void> {
    const name = (document.querySelector("#record-name") as HTMLInputElement).value.trim();
    const match = /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);
    if (!match) { this.toast("名前は小文字英数字とハイフンで入力してください"); return; }
    try {
      const yaml = stringifyRecordedScenario(name, this.device, this.startPath, this.events);
      const response = await fetch("/api/scenarios", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, yaml }) });
      const value = await response.json() as { error?: string };
      if (!response.ok) throw new Error(value.error || "記録を保存できませんでした");
      (document.querySelector("#record-name") as HTMLInputElement).hidden = true;
      (document.querySelector("#record-save") as HTMLButtonElement).hidden = true;
      (document.querySelector("#record-name") as HTMLInputElement).value = "";
      this.toast("シナリオを保存しました");
      window.dispatchEvent(new CustomEvent("uai-scenarios-changed"));
    } catch (cause) { this.toast(cause instanceof Error ? cause.message : "記録を保存できませんでした"); }
  }
}

type RecordedStep =
  | { click: string } | { input: { id: string; value: string } } | { check: { id: string; checked: boolean } }
  | { wait: number } | { key: string } | { navigate: string } | { capture: string };

function recordToSteps(events: RecordEvent[]): RecordedStep[] {
  const steps: RecordedStep[] = [];
  let previousTime: number | undefined;
  let previousEvent: RecordEvent | undefined;
  for (const event of events) {
    const step = recordedStep(event);
    if (!step) continue;
    const gap = previousTime === undefined ? 0 : event.t - previousTime;
    const mergeInput = event.kind === "input" && previousEvent?.kind === "input" && event.id === previousEvent.id;
    if (gap > 300 && !mergeInput) steps.push({ wait: Math.min(gap, 2000) });
    if (mergeInput && "input" in step) replaceInput(steps, step, event.id || "");
    else steps.push(step);
    previousTime = event.t;
    previousEvent = event;
  }
  return steps;
}

function recordedStep(event: RecordEvent): RecordedStep | null {
  if (event.kind !== "capture" && event.kind !== "navigated" && !event.id) return null;
  if (event.kind === "click") return { click: event.id! };
  if (event.kind === "input") return { input: { id: event.id!, value: event.value || "" } };
  if (event.kind === "change") return { check: { id: event.id!, checked: Boolean(event.checked) } };
  if (event.kind === "keydown") return event.key ? { key: event.key } : null;
  if (event.kind === "navigated") return event.path ? { navigate: event.path } : null;
  if (event.kind === "capture") return { capture: event.name || "capture" };
  return null;
}

function replaceInput(steps: RecordedStep[], step: Extract<RecordedStep, { input: unknown }>, id: string): void {
  let index = steps.length - 1;
  if (index >= 0 && "wait" in steps[index]) index -= 1;
  const previous = steps[index];
  if (previous && "input" in previous && previous.input.id === id) steps[index] = step;
  else steps.push(step);
}

function stringifyRecordedScenario(name: string, device: string, start: string, events: RecordEvent[]): string {
  const steps = recordToSteps(events).map(formatStep);
  return [`name: ${name}`, `device: ${JSON.stringify(device)}`, `start: ${JSON.stringify(start)}`, "steps:", ...steps.map((step) => `  - ${step}`)].join("\n") + "\n";
}

function formatStep(step: RecordedStep): string {
  if ("click" in step) return `click: ${JSON.stringify(step.click)}`;
  if ("input" in step) return `input: ${JSON.stringify(step.input)}`;
  if ("check" in step) return `check: ${JSON.stringify(step.check)}`;
  if ("wait" in step) return `wait: ${step.wait}`;
  if ("key" in step) return `key: ${JSON.stringify(step.key)}`;
  if ("navigate" in step) return `navigate: ${JSON.stringify(step.navigate)}`;
  return `capture: ${JSON.stringify(step.capture)}`;
}
