import { addObject, toCanvas, type CanvasObject } from "../../../shared/canvas-model.js";
import type { CanvasController } from "./canvas-controller.js";
import { isTyping, type CanvasTools } from "./canvas-tools.js";
import { newObjectId, numberField, stringField } from "./canvas-extra-objects.js";

const MAX_SIDE = 800;
const MIME_BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

interface ImageEntry {
  root: HTMLElement;
  image: HTMLImageElement;
}

// 参考画像。Ctrl+V と、ステージへのファイルのドラッグ＆ドロップで置く。
export function installImages(controller: CanvasController, tools: CanvasTools, toast: (message: string) => void): void {
  const elements = new Map<string, ImageEntry>();

  function render(): void {
    const canvas = document.querySelector<HTMLElement>("#canvas");
    if (!canvas) return;
    const alive = new Set<string>();
    controller.state.objects.forEach((object, index) => {
      if (object.kind !== "image") return;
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

  function updateEntry(entry: ImageEntry, object: CanvasObject, index: number): void {
    const width = numberField(object, "width", 320);
    const height = numberField(object, "height", 200);
    entry.root.hidden = !object.visible;
    entry.root.style.transform = `translate(${object.x}px, ${object.y}px) scale(${object.scale})`;
    entry.root.style.width = `${width}px`;
    entry.root.style.height = `${height}px`;
    entry.root.style.zIndex = String(index + 1);
    entry.root.classList.toggle("selected", controller.selected.includes(object.id));
    entry.root.classList.toggle("locked", object.locked);
    const src = stringField(object, "src", "");
    if (entry.image.getAttribute("src") !== src) entry.image.src = src;
  }

  async function place(blob: Blob, offset: number): Promise<void> {
    try {
      const mime = mimeOf(blob.type, blob instanceof File ? blob.name : "");
      if (!mime) throw new Error("対応していない画像の形式です(png / jpeg / webp / gif)");
      const [url, natural] = await Promise.all([upload(blob, mime), measure(blob)]);
      const size = fitSize(natural.width, natural.height);
      const stage = document.querySelector<HTMLElement>("#stage");
      const center = toCanvas(controller.state.camera, { x: (stage?.clientWidth ?? 800) / 2, y: (stage?.clientHeight ?? 600) / 2 });
      const image: CanvasObject = {
        id: newObjectId("image"), kind: "image", x: Math.round(center.x - size.width / 2 + offset),
        y: Math.round(center.y - size.height / 2 + offset), scale: 1, device: "", visible: true, locked: false,
        src: url, width: size.width, height: size.height
      };
      controller.apply(addObject(controller.state, image));
      controller.select([image.id]);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "画像を置けませんでした");
    }
  }

  async function placeAll(files: ReadonlyArray<File>): Promise<void> {
    for (const [index, file] of files.entries()) await place(file, index * 24);
  }

  tools.renderers.push(render);
  document.addEventListener("paste", (event) => {
    if (isTyping(event.target)) return;
    const files = clipboardImages(event.clipboardData);
    if (!files.length) return;
    event.preventDefault();
    void placeAll(files);
  });
  const stage = document.querySelector<HTMLElement>("#stage");
  stage?.addEventListener("dragover", (event) => { if (hasFiles(event.dataTransfer)) event.preventDefault(); });
  stage?.addEventListener("drop", (event) => {
    const files = droppedImages(event.dataTransfer);
    if (!files.length) return;
    event.preventDefault();
    void placeAll(files);
  });
}

function createEntry(id: string): ImageEntry {
  const root = document.createElement("div");
  root.className = "canvas-image";
  root.dataset.object = id;
  const image = document.createElement("img");
  image.draggable = false;
  image.alt = "参考画像";
  root.append(image, ...resizeHandles());
  return { root, image };
}

function resizeHandles(): HTMLElement[] {
  return ["nw", "ne", "sw", "se"].map((corner) => {
    const handle = document.createElement("i");
    handle.className = "resize-handle";
    handle.dataset.handle = corner;
    return handle;
  });
}

function mimeOf(type: string, fileName: string): string | null {
  const normalized = type.toLowerCase();
  if (normalized === "image/png" || normalized === "image/jpeg" || normalized === "image/jpg") return normalized === "image/jpg" ? "image/jpeg" : normalized;
  if (normalized === "image/webp" || normalized === "image/gif") return normalized;
  const extension = fileName.toLowerCase().split(".").pop() ?? "";
  return MIME_BY_EXTENSION[extension] ?? null;
}

function clipboardImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file && mimeOf(file.type || item.type, file.name)) files.push(file);
  }
  if (files.length) return files;
  return Array.from(data.files).filter((file) => mimeOf(file.type, file.name) !== null);
}

function droppedImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  return Array.from(data.files).filter((file) => mimeOf(file.type, file.name) !== null);
}

function hasFiles(data: DataTransfer | null): boolean {
  return Boolean(data && Array.from(data.types).includes("Files"));
}

function fitSize(width: number, height: number): { width: number; height: number } {
  const factor = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

function measure(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      const size = { width: image.naturalWidth, height: image.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(size);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("画像を読み込めませんでした"));
    };
    image.src = url;
  });
}

async function upload(blob: Blob, mime: string): Promise<string> {
  const response = await fetch("/api/canvas-assets", { method: "POST", headers: { "content-type": mime }, body: blob });
  const value = await response.json().catch(() => ({})) as { url?: string; error?: string };
  if (!response.ok || typeof value.url !== "string") throw new Error(value.error || "画像を保存できませんでした");
  return value.url;
}
