import type { UaiMessage, PaneName } from "../../shared/protocol.js";
import type { DebugValues, MergedControl, MergedPanel } from "../../shared/debug.js";
import { mergePanels, reconcileValues, setLinked, setValue, parseDebugValues } from "../../shared/debug.js";

type WindowState = { x: number; y: number; minimized: boolean; width?: number; height?: number };

/** 右下のつまみで縮められる最小の大きさ(タイトルバーが見える程度) */
const MIN_WIDTH = 140;
const MIN_HEIGHT = 38;

/** ウィンドウ幅 260px + 間隔 */
const WINDOW_SLOT = 272;

export class DebugWindows {
  private panelsByPane: Record<PaneName, import("../../shared/debug.js").DebugPanelDef[]> = { before: [], after: [] };
  private values: DebugValues = {};
  private saveTimer: number | null = null;
  private states = new Map<string, WindowState>();
  private windows = new Map<string, HTMLElement>();
  private dock: HTMLElement;
  private topZ = 1;
  private layer: HTMLElement;

  constructor(private readonly sendTo: (pane: PaneName, message: UaiMessage) => void, private readonly showToast: (message: string) => void) {
    this.layer = document.querySelector("#debug-layer") as HTMLElement;
    this.dock = document.querySelector("#debug-dock") as HTMLElement;
    this.readWindowState();
    void this.loadValues();
    window.addEventListener("beforeunload", () => {
      if (!this.saveTimer) return;
      window.clearTimeout(this.saveTimer);
      void this.saveValues();
    });
  }

  handleMessage(data: UaiMessage): void {
    if (data.type === "debugPanels") {
      this.panelsByPane = { ...this.panelsByPane, [data.pane]: data.panels };
      this.values = reconcileValues(this.values, this.merged());
      this.render();
      this.resendValues();
    }
    if (data.type === "ready") {
      this.values = reconcileValues(this.values, this.merged());
      for (const panel of this.merged()) {
        for (const control of panel.controls) {
          if (control.def.type === "button") continue;
          const stored = this.values[panel.name]?.[control.def.label];
          if (!stored) continue;
          if (control.def.type === "toggle") {
            this.sendTo(data.pane, { source: "uai", type: "debugInvoke", pane: data.pane, panel: panel.name, label: control.def.label, value: stored.before });
          } else if (stored.type === "slider") {
            const value = stored.linked ? stored.before : data.pane === "before" ? stored.before : stored.after;
            this.sendTo(data.pane, { source: "uai", type: "debugInvoke", pane: data.pane, panel: panel.name, label: control.def.label, value });
          }
        }
      }
    }
  }

  private merged(): MergedPanel[] {
    return mergePanels(this.panelsByPane.before, this.panelsByPane.after);
  }

  private async loadValues(): Promise<void> {
    try {
      const response = await fetch("/api/debug-values");
      if (!response.ok) throw new Error("デバッグ値を取得できませんでした");
      const unknown = await response.json() as unknown;
      this.values = reconcileValues(parseDebugValues(unknown), this.merged());
      this.render();
      this.resendValues();
    } catch (cause) {
      this.showToast(cause instanceof Error ? cause.message : "デバッグ値を取得できませんでした");
    }
  }

  private resendValues(): void {
    for (const pane of ["before", "after"] as const) {
      for (const panel of this.merged()) {
        for (const control of panel.controls) {
          if (control.def.type === "button") continue;
          const stored = this.values[panel.name]?.[control.def.label];
          if (!stored) continue;
          const value = stored.type === "toggle" ? stored.before
            : stored.linked ? stored.before : pane === "before" ? stored.before : stored.after;
          this.sendTo(pane, { source: "uai", type: "debugInvoke", pane, panel: panel.name, label: control.def.label, value });
        }
      }
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveValues();
    }, 300);
  }

  private async saveValues(): Promise<void> {
    try {
      const response = await fetch("/api/debug-values", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.values),
        keepalive: true
      });
      if (!response.ok) throw new Error("デバッグ値を保存できませんでした");
    } catch {
      this.showToast("デバッグ値を保存できませんでした");
    }
  }

  private render(): void {
    const merged = this.merged();
    const names = new Set(merged.map((panel) => panel.name));
    for (const [name, windowElement] of this.windows) {
      if (!names.has(name)) {
        windowElement.remove();
        this.windows.delete(name);
      }
    }
    for (const panel of merged) this.renderPanel(panel);
    this.renderDock();
    this.saveWindowState();
  }

  private renderPanel(panel: MergedPanel): void {
    let windowElement = this.windows.get(panel.name);
    if (!windowElement) {
      windowElement = this.createWindow(panel.name);
      this.windows.set(panel.name, windowElement);
      this.layer.append(windowElement);
    }
    const title = windowElement.querySelector(".debug-title-name") as HTMLElement;
    title.textContent = panel.name;
    const controls = windowElement.querySelector(".debug-controls") as HTMLElement;
    const seen = new Set<string>();
    for (const control of panel.controls) {
      const label = control.def.label;
      seen.add(label);
      let element = controls.querySelector(`[data-control="${CSS.escape(label)}"]`) as HTMLElement | null;
      if (!element) {
        element = document.createElement("div");
        element.className = "debug-control";
        element.dataset.control = label;
        controls.append(element);
      }
      this.renderControl(panel.name, control, element);
    }
    for (const element of Array.from(controls.children)) {
      if (!seen.has((element as HTMLElement).dataset.control || "")) element.remove();
    }
  }

  private createWindow(name: string): HTMLElement {
    const windowElement = document.createElement("section");
    windowElement.className = "debug-window";
    windowElement.innerHTML = '<div class="debug-title"><span class="debug-title-name"></span><button type="button" aria-label="最小化" title="最小化">−</button></div><div class="debug-controls"></div>';
    const state = this.states.get(name) || this.initialPosition();
    this.states.set(name, state);
    this.applyPosition(windowElement, state);
    const title = windowElement.querySelector(".debug-title") as HTMLElement;
    const minimize = title.querySelector("button") as HTMLButtonElement;
    minimize.addEventListener("click", () => this.minimize(name, true));
    title.addEventListener("pointerdown", (event) => this.startDrag(event, name, windowElement));
    windowElement.addEventListener("pointerdown", () => { windowElement.style.zIndex = String(++this.topZ); });
    this.watchSize(name, windowElement);
    if (state.minimized) this.minimize(name, true);
    return windowElement;
  }

  /** 右下のつまみ(CSS の resize)で変えた大きさを覚えておく */
  private watchSize(name: string, element: HTMLElement): void {
    let timer: number | null = null;
    new ResizeObserver(() => {
      // つまみで変えると style に幅と高さが入る。入っていなければ初期の大きさのまま
      if (!element.style.width || element.classList.contains("minimized")) return;
      const state = this.states.get(name);
      if (!state) return;
      const width = Math.max(MIN_WIDTH, element.offsetWidth);
      const height = Math.max(MIN_HEIGHT, element.offsetHeight);
      if (state.width === width && state.height === height) return;
      this.states.set(name, { ...state, width, height });
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => { timer = null; this.saveWindowState(); }, 300);
    }).observe(element);
  }

  private initialPosition(): WindowState {
    // 右上から左へ並べ、入りきらなければ下の段へ送る(重ならないように)
    const index = this.windows.size;
    const stage = document.querySelector("#stage") as HTMLElement;
    const perRow = Math.max(1, Math.floor((stage.clientWidth - 8) / WINDOW_SLOT));
    const column = index % perRow;
    const row = Math.floor(index / perRow);
    const x = Math.max(8, stage.clientWidth - WINDOW_SLOT * (column + 1));
    const y = 48 + row * 40;
    return { x, y, minimized: false };
  }

  private renderControl(panelName: string, control: MergedControl, element: HTMLElement): void {
    const def = control.def;
    element.replaceChildren();
    const row = document.createElement(def.type === "toggle" ? "label" : "div");
    row.className = "debug-control-row";
    const paneOnly = control.panes.length === 1 ? control.panes[0] === "after" ? "変更後のみ" : "変更前のみ" : "";
    const badge = document.createElement("span");
    badge.className = "debug-pane-label";
    badge.textContent = paneOnly;
    if (def.type === "button") {
      // ボタンは名前をボタン自身に書くので、見出しは出さない
      const button = document.createElement("button");
      button.type = "button";
      button.className = "debug-action";
      button.textContent = def.label;
      button.addEventListener("click", () => {
        for (const pane of control.panes) this.sendTo(pane, { source: "uai", type: "debugInvoke", pane, panel: panelName, label: def.label });
      });
      row.append(button);
      if (paneOnly) row.append(badge);
      element.append(row);
      return;
    }
    const label = document.createElement("span");
    label.className = "debug-control-label";
    label.textContent = def.label;
    row.append(label);
    if (paneOnly) row.append(badge);
    element.append(row);
    const stored = this.values[panelName]?.[def.label];
    if (def.type === "toggle") {
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = stored?.type === "toggle" ? stored.before : def.value;
      checkbox.addEventListener("change", () => {
        this.values = setValue(this.values, panelName, def.label, "both", checkbox.checked);
        this.sendTo("before", { source: "uai", type: "debugInvoke", pane: "before", panel: panelName, label: def.label, value: checkbox.checked });
        this.sendTo("after", { source: "uai", type: "debugInvoke", pane: "after", panel: panelName, label: def.label, value: checkbox.checked });
        this.scheduleSave();
      });
      row.append(checkbox);
      return;
    }
    const current = stored?.type === "slider" ? stored : null;
    const linked = current?.linked ?? true;
    const link = document.createElement("button");
    link.type = "button";
    link.textContent = "🔗";
    link.title = "左右を連動";
    link.setAttribute("aria-label", "左右を連動");
    link.setAttribute("aria-pressed", String(linked));
    link.addEventListener("click", () => {
      this.values = setLinked(this.values, panelName, def.label, !linked);
      this.render();
      this.restoreControl(panelName, def.label);
      this.scheduleSave();
    });
    row.append(link);
    this.renderSliderRows(panelName, def, element, linked, current);
  }

  private renderSliderRows(panelName: string, def: Extract<MergedControl["def"], { type: "slider" }>, element: HTMLElement, linked: boolean, stored: Extract<DebugValues[string][string], { type: "slider" }> | null): void {
    const sides: Array<{ pane: PaneName | "both"; label: string }> = linked
      ? [{ pane: "both", label: "" }]
      : [{ pane: "before", label: "変更前" }, { pane: "after", label: "変更後" }];
    for (const side of sides) {
      const row = document.createElement("div");
      row.className = "debug-control-row";
      if (side.label) {
        const sideLabel = document.createElement("span");
        sideLabel.className = "debug-pane-label";
        sideLabel.textContent = side.label;
        row.append(sideLabel);
      }
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(def.min);
      input.max = String(def.max);
      input.step = String(def.step);
      const value = side.pane === "before" ? stored?.before ?? def.value : side.pane === "after" ? stored?.after ?? def.value : stored?.before ?? def.value;
      input.value = String(value);
      const output = document.createElement("output");
      output.className = "debug-output";
      output.textContent = `${value}${def.unit || ""}`;
      input.addEventListener("input", () => {
        const numberValue = Number(input.value);
        output.textContent = `${numberValue}${def.unit || ""}`;
        this.values = setValue(this.values, panelName, def.label, side.pane, numberValue);
        if (side.pane === "both") {
          this.sendTo("before", { source: "uai", type: "debugInvoke", pane: "before", panel: panelName, label: def.label, value: numberValue });
          this.sendTo("after", { source: "uai", type: "debugInvoke", pane: "after", panel: panelName, label: def.label, value: numberValue });
        } else {
          this.sendTo(side.pane, { source: "uai", type: "debugInvoke", pane: side.pane, panel: panelName, label: def.label, value: numberValue });
        }
        this.scheduleSave();
      });
      const reset = document.createElement("button");
      reset.type = "button";
      reset.textContent = "↺";
      reset.title = "既定値に戻す";
      reset.addEventListener("click", () => {
        input.value = String(def.value);
        output.textContent = `${def.value}${def.unit || ""}`;
        this.values = setValue(this.values, panelName, def.label, side.pane, def.value);
        const pane: PaneName[] = side.pane === "both" ? ["before", "after"] : [side.pane];
        for (const target of pane) this.sendTo(target, { source: "uai", type: "debugInvoke", pane: target, panel: panelName, label: def.label, value: def.value });
        this.scheduleSave();
      });
      row.append(input, output, reset);
      element.append(row);
    }
  }

  private restoreControl(panelName: string, label: string): void {
    const stored = this.values[panelName]?.[label];
    if (!stored) return;
    if (stored.type === "slider") {
      const panes: PaneName[] = ["before", "after"];
      for (const pane of panes) {
        const value = stored.linked ? stored.before : pane === "before" ? stored.before : stored.after;
        this.sendTo(pane, { source: "uai", type: "debugInvoke", pane, panel: panelName, label, value });
      }
    }
  }

  private minimize(name: string, minimized: boolean): void {
    const state = this.states.get(name) || this.initialPosition();
    const next = { ...state, minimized };
    this.states.set(name, next);
    const windowElement = this.windows.get(name);
    if (windowElement) windowElement.classList.toggle("minimized", minimized);
    this.saveWindowState();
    this.renderDock();
  }

  private renderDock(): void {
    this.dock.replaceChildren();
    for (const [name, state] of this.states) {
      if (!state.minimized || !this.windows.has(name)) continue;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = name;
      chip.addEventListener("click", () => this.minimize(name, false));
      this.dock.append(chip);
    }
  }

  private startDrag(event: PointerEvent, name: string, windowElement: HTMLElement): void {
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    const title = event.currentTarget as HTMLElement;
    title.setPointerCapture(event.pointerId);
    const state = this.states.get(name) || { x: 0, y: 0, minimized: false };
    const startX = event.clientX;
    const startY = event.clientY;
    const move = (moveEvent: PointerEvent) => {
      const next = { ...state, x: state.x + moveEvent.clientX - startX, y: state.y + moveEvent.clientY - startY };
      const stage = document.querySelector("#stage") as HTMLElement;
      next.x = Math.min(Math.max(0, next.x), Math.max(0, stage.clientWidth - windowElement.offsetWidth));
      next.y = Math.min(Math.max(0, next.y), Math.max(0, stage.clientHeight - windowElement.offsetHeight));
      this.states.set(name, next);
      this.applyPosition(windowElement, next);
    };
    const end = () => {
      title.removeEventListener("pointermove", move);
      title.removeEventListener("pointerup", end);
      title.removeEventListener("pointercancel", end);
      this.saveWindowState();
    };
    title.addEventListener("pointermove", move);
    title.addEventListener("pointerup", end);
    title.addEventListener("pointercancel", end);
  }

  private applyPosition(element: HTMLElement, state: WindowState): void {
    element.style.left = `${state.x}px`;
    element.style.top = `${state.y}px`;
    if (state.width && state.height) {
      element.style.width = `${state.width}px`;
      element.style.height = `${state.height}px`;
    }
  }

  private readWindowState(): void {
    try {
      const parsed = JSON.parse(localStorage.getItem("uai.debugWindows") || "{}") as Record<string, WindowState>;
      for (const [name, state] of Object.entries(parsed)) {
        if (typeof state.x === "number" && typeof state.y === "number" && typeof state.minimized === "boolean") this.states.set(name, state);
      }
    } catch { this.states.clear(); }
  }

  private saveWindowState(): void {
    try {
      const record: Record<string, WindowState> = {};
      for (const [name, state] of this.states) record[name] = state;
      localStorage.setItem("uai.debugWindows", JSON.stringify(record));
    } catch { /* 保存失敗でもウィンドウは動作を続ける */ }
  }
}
