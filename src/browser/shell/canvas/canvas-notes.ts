import { addObject, findObject, toCanvas, type CanvasObject } from "../../../shared/canvas-model.js";
import { stagePoint } from "./canvas-input.js";
import type { CanvasController } from "./canvas-controller.js";
import type { CanvasTools } from "./canvas-tools.js";
import { newObjectId, numberField, textOf, updateFields } from "./canvas-extra-objects.js";

const NOTE_WIDTH = 220;
const NOTE_HEIGHT = 140;
const NOTE_COLORS = ["yellow", "blue", "green", "pink"] as const;
type NoteColor = typeof NOTE_COLORS[number];

interface NoteEntry {
  root: HTMLElement;
  content: HTMLElement;
}

// メモ(付箋)。クリックで置き、ダブルクリックで編集する。文字は textContent だけを使う。
export function installNotes(controller: CanvasController, tools: CanvasTools, toast: (message: string) => void): void {
  const elements = new Map<string, NoteEntry>();
  let editingId: string | null = null;
  let draft = "";

  function createEntry(id: string): NoteEntry {
    const root = document.createElement("div");
    root.className = "canvas-note";
    root.dataset.object = id;
    const content = document.createElement("div");
    content.className = "note-content";
    content.tabIndex = 0;
    root.append(content, ...resizeHandles());
    content.addEventListener("pointerdown", (event) => { if (editingId === id) event.stopPropagation(); });
    content.addEventListener("input", () => { if (editingId === id) draft = content.textContent ?? ""; });
    content.addEventListener("blur", () => { if (editingId === id) finishEdit(); });
    root.addEventListener("dblclick", (event) => { event.stopPropagation(); beginEdit(id); });
    return { root, content };
  }

  function render(): void {
    const canvas = document.querySelector<HTMLElement>("#canvas");
    if (!canvas) return;
    const alive = new Set<string>();
    controller.state.objects.forEach((object, index) => {
      if (object.kind !== "note") return;
      alive.add(object.id);
      let entry = elements.get(object.id);
      if (!entry) {
        entry = createEntry(object.id);
        elements.set(object.id, entry);
        canvas.append(entry.root);
      }
      updateEntry(entry, object, index);
    });
    for (const [id, entry] of elements) {
      if (!alive.has(id)) { entry.root.remove(); elements.delete(id); }
    }
  }

  function updateEntry(entry: NoteEntry, object: CanvasObject, index: number): void {
    const width = numberField(object, "width", NOTE_WIDTH);
    const height = numberField(object, "height", NOTE_HEIGHT);
    entry.root.hidden = !object.visible;
    entry.root.style.transform = `translate(${object.x}px, ${object.y}px) scale(${object.scale})`;
    entry.root.style.width = `${width}px`;
    entry.root.style.height = `${height}px`;
    entry.root.style.zIndex = String(index + 1);
    entry.root.classList.toggle("selected", controller.selected.includes(object.id));
    entry.root.classList.toggle("locked", object.locked);
    entry.root.dataset.color = noteColorOf(object);
    if (editingId === object.id) {
      entry.content.contentEditable = "true";
    } else {
      entry.content.contentEditable = "false";
      entry.content.textContent = textOf(object);
    }
  }

  function beginEdit(id: string): void {
    if (editingId === id) return;
    const object = findObject(controller.state, id);
    const entry = elements.get(id);
    if (!object || object.locked || !entry) return;
    if (editingId) finishEdit();
    editingId = id;
    draft = textOf(object);
    entry.content.contentEditable = "true";
    entry.content.textContent = draft;
    entry.content.focus();
    caretToEnd(entry.content);
  }

  function finishEdit(): void {
    if (!editingId) return;
    const id = editingId;
    const text = draft;
    editingId = null;
    const entry = elements.get(id);
    if (entry) entry.content.contentEditable = "false";
    const object = findObject(controller.state, id);
    if (!object) return;
    if (textOf(object) === text) {
      if (entry) entry.content.textContent = textOf(object);
      return;
    }
    controller.apply(updateFields(controller.state, id, { text }));
  }

  tools.renderers.push(render);

  // 編集中にメモの外を押したら編集を終える(キャンバスの操作が既定の動作を止めると、blur が起きないため)
  document.addEventListener("pointerdown", (event) => {
    if (!editingId) return;
    const entry = elements.get(editingId);
    if (entry && !entry.content.contains(event.target as Node)) finishEdit();
  }, true);

  tools.onPointerDown("note", (event) => {
    // 既定の動作を止める。止めないと、続く mousedown でフォーカスが背景に移り、置いた直後に編集が終わってしまう
    event.preventDefault();
    const point = toCanvas(controller.state.camera, stagePoint(event));
    const note: CanvasObject = {
      id: newObjectId("note"), kind: "note", x: Math.round(point.x), y: Math.round(point.y), scale: 1,
      device: "", visible: true, locked: false, text: "", color: "yellow", width: NOTE_WIDTH, height: NOTE_HEIGHT
    };
    try {
      controller.apply(addObject(controller.state, note));
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "メモを置けませんでした");
      return true;
    }
    controller.select([note.id]);
    tools.set("pointer");
    beginEdit(note.id);
    return true;
  });

  document.addEventListener("keydown", (event) => {
    if (!editingId || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    finishEdit();
  }, true);
}

function resizeHandles(): HTMLElement[] {
  return ["nw", "ne", "sw", "se"].map((corner) => {
    const handle = document.createElement("i");
    handle.className = "resize-handle";
    handle.dataset.handle = corner;
    return handle;
  });
}

function noteColorOf(object: CanvasObject): NoteColor {
  const color = object.color;
  return NOTE_COLORS.includes(color as NoteColor) ? color as NoteColor : "yellow";
}

function caretToEnd(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
