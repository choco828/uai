import { addObject, bringForward, bringToFront, findObject, moveObjects, removeObjects, sendBackward, sendToBack, setLocked, setVisible, toCanvas, toScreen, type CanvasObject, type CanvasState, type Point } from "../../../shared/canvas-model.js";
import { canvasRectToIframe } from "../../../shared/canvas-selection.js";
import { snapCanvasRect, type CanvasRect, type SnapGuide } from "../../../shared/canvas-snap.js";
import { prepareStroke, strokeHitTest } from "../../../shared/stroke.js";
import { WINDOW_BORDER, WINDOW_TITLE_HEIGHT, type CanvasController } from "./canvas-controller.js";
import { isTyping, type CanvasTools } from "./canvas-tools.js";
import { frameOf } from "./window-render.js";
import { showContextMenu, type MenuItem } from "./popup.js";

const SETTINGS_KEY = "uai.canvas.pen";
const PALETTE = ["#111827", "#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6"];
const DEFAULT_SETTINGS = { color: "#111827", size: 3 };
type PenSettings = { color: string; size: number };
type StrokeObject = CanvasObject & { kind: "stroke"; width: number; height: number; points: Point[]; color: string; size: number };
type ActiveGesture =
  | { kind: "pen"; start: CanvasState; pointerId: number; id: string; points: Point[]; color: string; size: number }
  | { kind: "eraser"; start: CanvasState; pointerId: number; last: Point; deleted: Set<string> }
  | { kind: "marquee"; start: Point; pointerId: number; shift: boolean; rect: HTMLElement };

/** ペン・消しゴム・複数選択・スナップと線のメニューを登録する。 */
export function installCanvasStrokes(controller: CanvasController, tools: CanvasTools, toast: (message: string) => void): void {
  const strokes = new CanvasStrokes(controller, tools, toast);
  strokes.install();
}

class CanvasStrokes {
  private active: ActiveGesture | null = null;
  private settings: PenSettings;
  private guides: HTMLElement[] = [];

  constructor(private readonly controller: CanvasController, private readonly tools: CanvasTools, private readonly toast: (message: string) => void) {
    this.settings = readSettings(toast);
  }

  install(): void {
    this.tools.onPointerDown("pen", (event, stage) => this.startPen(event, stage));
    this.tools.onPointerDown("eraser", (event, stage) => this.startEraser(event, stage));
    this.tools.onPointerDown("pointer", (event, stage) => this.startMarquee(event, stage));
    this.tools.moveAdjustment = (start, ids, dx, dy, alt) => this.adjustMove(start, ids, dx, dy, alt);
    this.tools.clearMoveGuides = () => this.clearMoveGuides();
    this.tools.renderers.push((_controller, canvas) => this.renderStrokes(canvas));
    this.tools.propertyRenderers.push(() => this.renderPenProperties());
    this.tools.contextMenus.push((id, x, y) => this.openStrokeMenu(id, x, y));
    const stage = document.querySelector<HTMLElement>("#stage");
    if (!stage) throw new Error("キャンバスの領域が見つかりません");
    stage.addEventListener("pointermove", (event) => this.move(event, stage));
    stage.addEventListener("pointerup", (event) => this.finish(event, stage));
    stage.addEventListener("pointercancel", (event) => this.finish(event, stage, true));
    document.addEventListener("keydown", (event) => this.onKeyDown(event));
  }

  /** CanvasInput が移動量を適用する直前に呼ぶ。 */
  adjustMove(start: CanvasState, ids: string[], dx: number, dy: number, alt: boolean): { dx: number; dy: number } {
    if (alt) { this.clearGuides(); return { dx, dy }; }
    const moving = unionRects(start, ids, this.controller);
    if (!moving) return { dx, dy };
    const selected = new Set(ids);
    const others = start.objects.filter((object) => object.visible && !selected.has(object.id)).map((object) => rectOf(object, this.controller));
    const zoom = this.controller.state.camera.zoom;
    const result = snapCanvasRect({ ...moving, x: moving.x + dx, y: moving.y + dy }, others, 6 / zoom);
    this.showGuides(result.guides);
    return { dx: dx + result.dx, dy: dy + result.dy };
  }

  clearMoveGuides(): void { this.clearGuides(); }

  private startPen(event: PointerEvent, stage: HTMLElement): boolean {
    if (event.button !== 0) return false;
    event.preventDefault();
    const point = this.canvasPoint(event);
    const active: ActiveGesture = { kind: "pen", start: this.controller.state, pointerId: event.pointerId, id: strokeId(), points: [point], ...this.settings };
    this.active = active;
    stage.setPointerCapture(event.pointerId);
    this.previewStroke(active, false);
    return true;
  }

  private startEraser(event: PointerEvent, stage: HTMLElement): boolean {
    if (event.button !== 0) return false;
    event.preventDefault();
    const active: ActiveGesture = { kind: "eraser", start: this.controller.state, pointerId: event.pointerId, last: this.canvasPoint(event), deleted: new Set() };
    this.active = active;
    stage.setPointerCapture(event.pointerId);
    this.eraseAt(active, active.last);
    return true;
  }

  private startMarquee(event: PointerEvent, stage: HTMLElement): boolean {
    if (event.button !== 0 || (event.target as HTMLElement).closest("[data-object], .debug-window, #debug-dock")) return false;
    event.preventDefault();
    const box = stage.getBoundingClientRect();
    const start = { x: event.clientX - box.left, y: event.clientY - box.top };
    const rect = document.createElement("div");
    rect.className = "canvas-selection-rect";
    stage.append(rect);
    this.active = { kind: "marquee", start, pointerId: event.pointerId, shift: event.shiftKey, rect };
    stage.setPointerCapture(event.pointerId);
    return true;
  }

  private move(event: PointerEvent, stage: HTMLElement): void {
    const active = this.active;
    if (!active || active.pointerId !== event.pointerId) return;
    if (active.kind === "pen") this.extendPen(active, this.canvasPoint(event));
    else if (active.kind === "eraser") this.extendEraser(active, this.canvasPoint(event));
    else this.updateMarquee(active, event, stage);
  }

  private finish(event: PointerEvent, stage: HTMLElement, cancelled = false): void {
    const active = this.active;
    if (!active || active.pointerId !== event.pointerId) return;
    this.active = null;
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    if (active.kind === "pen") {
      if (cancelled) { this.controller.preview(active.start); return; }
      this.extendPen(active, this.canvasPoint(event));
      this.previewStroke(active, true);
      this.controller.commitFrom(active.start);
    } else if (active.kind === "eraser") {
      if (cancelled) this.controller.preview(active.start);
      else { this.extendEraser(active, this.canvasPoint(event)); this.controller.commitFrom(active.start); }
    }
    else this.finishMarquee(active, event, stage, cancelled);
  }

  private extendPen(active: Extract<ActiveGesture, { kind: "pen" }>, point: Point): void {
    const last = active.points[active.points.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 0.5) return;
    active.points = [...active.points, point];
    this.previewStroke(active, false);
  }

  private previewStroke(active: Extract<ActiveGesture, { kind: "pen" }>, final: boolean): void {
    const geometry = prepareStroke(active.points, final ? 0.75 : 0);
    const stroke: StrokeObject = { id: active.id, kind: "stroke", ...geometry, color: active.color, size: active.size, scale: 1, device: "", visible: true, locked: false };
    const base = this.controller.state.objects.some((item) => item.id === active.id) ? this.controller.state : active.start;
    const next = base.objects.some((item) => item.id === active.id)
      ? { ...base, objects: base.objects.map((item) => item.id === active.id ? stroke : item) }
      : addObject(base, stroke);
    this.controller.preview(next);
  }

  private extendEraser(active: Extract<ActiveGesture, { kind: "eraser" }>, point: Point): void {
    this.eraseAt(active, point);
    active.last = point;
  }

  private eraseAt(active: Extract<ActiveGesture, { kind: "eraser" }>, point: Point): void {
    const thresholdScale = 6 / this.controller.state.camera.zoom;
    for (const object of active.start.objects) {
      if (!isStroke(object) || active.deleted.has(object.id) || object.locked || !object.visible) continue;
      if (strokeHitTest(object, point, object.size * object.scale / 2 + thresholdScale)) active.deleted.add(object.id);
    }
    if (active.deleted.size) this.controller.preview(removeObjects(active.start, [...active.deleted]));
  }

  private updateMarquee(active: Extract<ActiveGesture, { kind: "marquee" }>, event: PointerEvent, stage: HTMLElement): void {
    const end = stagePoint(event, stage);
    const left = Math.min(active.start.x, end.x);
    const top = Math.min(active.start.y, end.y);
    active.rect.style.left = `${left}px`;
    active.rect.style.top = `${top}px`;
    active.rect.style.width = `${Math.abs(end.x - active.start.x)}px`;
    active.rect.style.height = `${Math.abs(end.y - active.start.y)}px`;
  }

  private finishMarquee(active: Extract<ActiveGesture, { kind: "marquee" }>, event: PointerEvent, stage: HTMLElement, cancelled: boolean): void {
    active.rect.remove();
    if (cancelled) return;
    const end = stagePoint(event, stage);
    if (Math.hypot(end.x - active.start.x, end.y - active.start.y) < 3) {
      if (!active.shift) this.controller.select([]);
      return;
    }
    const camera = this.controller.state.camera;
    const first = toCanvas(camera, active.start);
    const last = toCanvas(camera, end);
    const area = { x: Math.min(first.x, last.x), y: Math.min(first.y, last.y), width: Math.abs(last.x - first.x), height: Math.abs(last.y - first.y) };
    const hits = this.controller.state.objects.filter((object) => object.visible && !object.locked && overlaps(area, rectOf(object, this.controller))).map((object) => object.id);
    this.controller.select(active.shift ? [...new Set([...this.controller.selected, ...hits])] : hits);
  }

  private renderStrokes(canvas: HTMLElement): void {
    canvas.querySelectorAll(".canvas-stroke").forEach((element) => element.remove());
    this.controller.state.objects.forEach((object, index) => {
      if (isStroke(object)) canvas.append(this.strokeElement(object, index));
    });
  }

  private strokeElement(object: StrokeObject, index: number): HTMLElement {
    const element = document.createElement("div");
    element.className = "canvas-stroke";
    element.dataset.object = object.id;
    element.hidden = !object.visible;
    element.style.cssText = `left:${object.x}px;top:${object.y}px;width:${object.width}px;height:${object.height}px;transform:scale(${object.scale});z-index:${index + 1}`;
    element.classList.toggle("selected", this.controller.selected.includes(object.id));
    element.classList.toggle("locked", object.locked);
    element.append(this.strokeSvg(object));
    for (const handle of ["nw", "ne", "sw", "se"]) {
      const node = document.createElement("i");
      node.className = "resize-handle";
      node.dataset.handle = handle;
      element.append(node);
    }
    return element;
  }

  private strokeSvg(object: StrokeObject): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", String(object.width));
    svg.setAttribute("height", String(object.height));
    svg.setAttribute("viewBox", `0 0 ${object.width} ${object.height}`);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", object.points.map((point, index) => `${index ? "L" : "M"}${point.x} ${point.y}`).join(" "));
    path.setAttribute("stroke", object.color);
    path.setAttribute("stroke-width", String(object.size));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("fill", "none");
    // 細い線でもクリック・右クリックしやすいよう、見えない太い線を下に敷いて当たり判定にする
    const hit = path.cloneNode() as SVGPathElement;
    hit.setAttribute("class", "stroke-hit");
    hit.setAttribute("stroke", "transparent");
    hit.setAttribute("stroke-width", String(object.size + 14 / Math.max(this.controller.state.camera.zoom, 0.05)));
    svg.append(hit, path);
    return svg;
  }

  private renderPenProperties(): void {
    const host = document.querySelector<HTMLElement>("#property-content");
    if (!host) return;
    const current = host.querySelector<HTMLElement>(".pen-settings");
    if (this.tools.current !== "pen") { current?.remove(); return; }
    if (current?.contains(document.activeElement)) return;
    current?.remove();
    host.append(this.penSettingsElement());
  }

  private penSettingsElement(): HTMLElement {
    const section = document.createElement("section");
    section.className = "pen-settings";
    section.append(Object.assign(document.createElement("h3"), { textContent: "ペン" }));
    const palette = document.createElement("div");
    palette.className = "pen-colors";
    for (const color of PALETTE) palette.append(this.colorButton(color));
    const picker = Object.assign(document.createElement("input"), { type: "color", value: this.settings.color });
    picker.setAttribute("aria-label", "線の色");
    picker.addEventListener("input", () => this.updateSettings({ ...this.settings, color: picker.value }));
    palette.append(picker);
    const sizeLabel = document.createElement("label");
    sizeLabel.className = "pen-size";
    sizeLabel.append(Object.assign(document.createElement("span"), { textContent: "太さ" }));
    const range = Object.assign(document.createElement("input"), { type: "range", min: "1", max: "24", value: String(this.settings.size) });
    const output = Object.assign(document.createElement("output"), { textContent: String(this.settings.size) });
    range.setAttribute("aria-label", "線の太さ");
    range.addEventListener("input", () => { this.updateSettings({ ...this.settings, size: Number(range.value) }); output.textContent = range.value; });
    sizeLabel.append(range, output);
    section.append(palette, sizeLabel);
    return section;
  }

  private colorButton(color: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "pen-color";
    button.style.backgroundColor = color;
    button.dataset.tip = `色 ${color}`;
    button.setAttribute("aria-label", `色 ${color}`);
    button.setAttribute("aria-pressed", String(color === this.settings.color));
    button.addEventListener("click", () => this.updateSettings({ ...this.settings, color }));
    return button;
  }

  private updateSettings(next: PenSettings): void {
    this.settings = { color: next.color, size: Math.min(24, Math.max(1, next.size)) };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); }
    catch { this.toast("ペン設定を保存できませんでした"); }
    document.querySelectorAll<HTMLButtonElement>(".pen-color").forEach((button) => button.setAttribute("aria-pressed", String(button.style.backgroundColor === cssColor(this.settings.color))));
  }

  private openStrokeMenu(id: string, x: number, y: number): boolean {
    const object = findObject(this.controller.state, id);
    if (!object || !isStroke(object)) return false;
    showContextMenu(x, y, this.strokeMenuItems(object));
    return true;
  }

  private strokeMenuItems(object: StrokeObject): MenuItem[] {
    const ids = selectedStrokeIds(this.controller, object.id);
    const overlap = topSelectionTarget(this.controller.state, object, this.controller);
    return [
      { label: "この範囲でモック修正を書く", disabled: !overlap, action: () => { if (overlap) this.selectInTarget(object, overlap); } },
      { label: "前面へ", action: () => this.layer(ids, "forward"), separatorBefore: true },
      { label: "背面へ", action: () => this.layer(ids, "backward") },
      { label: "最前面へ", action: () => this.layer(ids, "front") },
      { label: "最背面へ", action: () => this.layer(ids, "back") },
      { label: "複製", action: () => this.duplicate(ids), separatorBefore: true },
      { label: "削除", action: () => this.delete(ids) },
      { label: object.locked ? "ロックを解除" : "ロック", action: () => this.controller.apply(setLocked(this.controller.state, object.id, !object.locked)), separatorBefore: true },
      { label: object.visible ? "非表示" : "表示", action: () => this.controller.apply(setVisible(this.controller.state, object.id, !object.visible)) }
    ];
  }

  private selectInTarget(object: StrokeObject, targetId: string): void {
    const target = findObject(this.controller.state, targetId);
    const card = targetId.startsWith("card:");
    const frame = card
      ? document.querySelector<HTMLIFrameElement>(`.canvas-card[data-object="${CSS.escape(targetId)}"] iframe`)
      : frameOf(targetId as "before" | "after");
    if (!target || !frame?.contentWindow) { this.toast("モック修正の範囲を画面に送れませんでした"); return; }
    const rect = canvasRectToIframe(rectOf(object, this.controller), target, WINDOW_BORDER, card ? 28 : WINDOW_TITLE_HEIGHT);
    const pane = card ? "after" : targetId as "before" | "after";
    try { frame.contentWindow.postMessage({ source: "uai", type: "selectRect", pane, rect }, location.origin); }
    catch { this.toast("モック修正の範囲を画面に送れませんでした"); }
  }

  private layer(ids: string[], action: "forward" | "backward" | "front" | "back"): void {
    const update = { forward: bringForward, backward: sendBackward, front: bringToFront, back: sendToBack }[action];
    this.controller.apply(update(this.controller.state, ids));
  }

  private duplicate(ids: string[]): void {
    let next = this.controller.state;
    const copies = ids.map((id) => findObject(next, id)).filter((item): item is StrokeObject => Boolean(item && isStroke(item))).map((item) => ({ ...item, id: strokeId(), x: item.x + 24, y: item.y + 24 }));
    for (const copy of copies) next = addObject(next, copy);
    if (!copies.length) return;
    this.controller.apply(next);
    this.controller.select(copies.map((item) => item.id));
  }

  private delete(ids: string[]): void {
    this.controller.apply(removeObjects(this.controller.state, ids));
    this.controller.select(this.controller.selected.filter((id) => !ids.includes(id)));
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (isTyping(event.target)) return;
    const ids = selectedStrokeIds(this.controller);
    if (!ids.length) return;
    if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); this.delete(ids); }
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") { event.preventDefault(); event.stopPropagation(); this.duplicate(ids); }
  }

  private showGuides(guides: ReadonlyArray<SnapGuide>): void {
    this.clearGuides();
    const stage = document.querySelector<HTMLElement>("#stage");
    if (!stage) return;
    for (const guide of guides) {
      const line = document.createElement("div");
      line.className = `canvas-snap-guide ${guide.axis === "x" ? "vertical" : "horizontal"}`;
      const point = toScreen(this.controller.state.camera, guide.axis === "x" ? { x: guide.position, y: 0 } : { x: 0, y: guide.position });
      if (guide.axis === "x") line.style.left = `${point.x}px`;
      else line.style.top = `${point.y}px`;
      stage.append(line);
      this.guides.push(line);
    }
  }

  private clearGuides(): void { this.guides.forEach((line) => line.remove()); this.guides = []; }
  private canvasPoint(event: PointerEvent): Point { return toCanvas(this.controller.state.camera, stagePoint(event)); }
}

function readSettings(toast: (message: string) => void): PenSettings {
  try {
    const value = localStorage.getItem(SETTINGS_KEY);
    if (!value) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(value) as Partial<PenSettings>;
    const color = typeof parsed.color === "string" && /^#[\da-f]{6}$/i.test(parsed.color) ? parsed.color : DEFAULT_SETTINGS.color;
    const size = typeof parsed.size === "number" && Number.isFinite(parsed.size) ? Math.min(24, Math.max(1, parsed.size)) : DEFAULT_SETTINGS.size;
    return { color, size };
  } catch { toast("ペン設定を読み込めませんでした"); return { ...DEFAULT_SETTINGS }; }
}

function isStroke(object: CanvasObject): object is StrokeObject {
  return object.kind === "stroke" && Array.isArray(object.points) && typeof object.width === "number" && typeof object.height === "number";
}

function strokeId(): string { return `stroke:${crypto.randomUUID().slice(0, 8)}`; }

function selectedStrokeIds(controller: CanvasController, fallback?: string): string[] {
  const ids = controller.selected.length ? [...controller.selected] : fallback ? [fallback] : [];
  return ids.filter((id) => { const object = findObject(controller.state, id); return Boolean(object && isStroke(object)); });
}

function rectOf(object: CanvasObject, controller: CanvasController): CanvasRect {
  const size = controller.sizeOf(object);
  return { x: object.x, y: object.y, width: size.width * object.scale, height: size.height * object.scale };
}

function unionRects(state: CanvasState, ids: string[], controller: CanvasController): CanvasRect | undefined {
  const boxes = state.objects.filter((object) => ids.includes(object.id)).map((object) => rectOf(object, controller));
  if (!boxes.length) return undefined;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

function overlaps(first: CanvasRect, second: CanvasRect): boolean {
  return first.x <= second.x + second.width && first.x + first.width >= second.x && first.y <= second.y + second.height && first.y + first.height >= second.y;
}

function topSelectionTarget(state: CanvasState, stroke: StrokeObject, controller: CanvasController): string | undefined {
  const rect = rectOf(stroke, controller);
  return [...state.objects].reverse().find((item) => (item.kind === "window" || item.kind === "card") && item.visible && overlaps(rect, rectOf(item, controller)))?.id;
}

function stagePoint(event: { clientX: number; clientY: number }, stage?: HTMLElement): Point {
  const rect = (stage ?? document.querySelector<HTMLElement>("#stage"))?.getBoundingClientRect();
  return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
}

function cssColor(value: string): string {
  const match = value.toLowerCase().match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/);
  return match ? `rgb(${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)})` : value;
}
