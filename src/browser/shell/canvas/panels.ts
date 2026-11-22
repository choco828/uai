import { reorder, setDevice, setLocked, setPosition, setScale, setVisible, type CanvasObject } from "../../../shared/canvas-model.js";
import { setIcon } from "../icons.js";
import type { CanvasController } from "./canvas-controller.js";
import { textOf, updateFields } from "./canvas-extra-objects.js";

/** レイヤーの表示名。後の段階でカードやメモが増えたら、ここに足す */
export function objectLabel(object: CanvasObject): string {
  if (object.kind === "window") return object.id === "before" ? "変更前" : "変更後";
  if (object.kind === "card") {
    const board = typeof object.board === "string" ? object.board : "";
    const letter = typeof object.letter === "string" ? object.letter : "";
    return `${board} ${letter === "original" ? "原案" : letter}`;
  }
  if (object.kind === "note") {
    const text = textOf(object).slice(0, 12);
    return text ? `メモ ${text}` : "メモ";
  }
  if (object.kind === "image") return "画像";
  if (object.kind === "stroke") return "線";
  return typeof object.label === "string" ? object.label : object.id;
}

function iconButton(name: string, tip: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  setIcon(button, name, tip);
  button.addEventListener("click", (event) => { event.stopPropagation(); onClick(); });
  return button;
}

// レイヤーパネル: 最前面が上。クリックで選択、ドラッグで並べ替え、目と鍵で表示とロック。
export function renderLayerPanel(controller: CanvasController): void {
  const list = document.querySelector<HTMLElement>("#layer-list");
  if (!list) return;
  const { state, selected } = controller;
  const rows = [...state.objects].reverse().map((object) => {
    const row = document.createElement("div");
    row.className = "layer-row";
    row.dataset.layer = object.id;
    row.draggable = true;
    row.classList.toggle("selected", selected.includes(object.id));
    row.classList.toggle("hidden-layer", !object.visible);
    const name = document.createElement("span");
    name.className = "layer-name";
    name.textContent = objectLabel(object);
    row.append(
      iconButton(object.visible ? "eye" : "eye-off", object.visible ? "隠す" : "表示する", () => controller.apply(setVisible(controller.state, object.id, !object.visible))),
      name,
      iconButton(object.locked ? "lock" : "unlock", object.locked ? "ロックを解除" : "ロック", () => controller.apply(setLocked(controller.state, object.id, !object.locked)))
    );
    row.addEventListener("click", () => controller.selectFromLayers(object.id));
    row.addEventListener("dragstart", (event) => event.dataTransfer?.setData("text/plain", object.id));
    row.addEventListener("dragover", (event) => event.preventDefault());
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      const id = event.dataTransfer?.getData("text/plain");
      const toIndex = controller.state.objects.findIndex((item) => item.id === object.id);
      if (id && id !== object.id && toIndex >= 0) controller.apply(reorder(controller.state, id, toIndex));
    });
    return row;
  });
  list.replaceChildren(...rows);
}

// プロパティパネル: 選択中の窓の端末・倍率・位置。
export function renderPropertyPanel(controller: CanvasController): void {
  const host = document.querySelector<HTMLElement>("#property-content");
  if (!host) return;
  const object = controller.state.objects.find((item) => item.id === controller.selected[0]);
  if (!object) {
    host.replaceChildren(Object.assign(document.createElement("p"), { className: "property-empty", textContent: "オブジェクトを選ぶと、ここに設定が出ます" }));
    return;
  }
  // 入力中に描き直すとフォーカスが外れるので、同じオブジェクトなら値だけ更新する
  if (host.dataset.object === object.id && host.contains(document.activeElement)) return;
  host.dataset.object = object.id;
  const form = document.createElement("div");
  form.className = "property-form";
  form.append(heading(objectLabel(object)));
  if (object.kind === "window") form.append(field("端末", deviceSelect(controller, object)));
  if (object.kind === "note") form.append(field("色", noteColorSelect(controller, object)));
  form.append(
    field("倍率 %", numberInput("window-scale", Math.round(object.scale * 100), (value) => controller.apply(setScale(controller.state, object.id, value / 100)))),
    field("X", numberInput("window-x", Math.round(object.x), (value) => controller.apply(setPosition(controller.state, object.id, value, object.y)))),
    field("Y", numberInput("window-y", Math.round(object.y), (value) => controller.apply(setPosition(controller.state, object.id, object.x, value))))
  );
  host.replaceChildren(form);
}

function heading(text: string): HTMLElement {
  return Object.assign(document.createElement("h3"), { className: "property-title", textContent: text });
}

function field(label: string, control: HTMLElement): HTMLLabelElement {
  const wrapper = document.createElement("label");
  wrapper.append(Object.assign(document.createElement("span"), { textContent: label }), control);
  return wrapper;
}

function deviceSelect(controller: CanvasController, object: CanvasObject): HTMLSelectElement {
  const select = document.createElement("select");
  select.id = "window-device";
  for (const device of controller.devices) select.append(new Option(device.name, device.id, false, device.id === controller.deviceOf(object)?.id));
  select.addEventListener("change", () => controller.apply(setDevice(controller.state, object.id, select.value)));
  return select;
}

function numberInput(id: string, value: number, onChange: (value: number) => void): HTMLInputElement {
  const input = Object.assign(document.createElement("input"), { id, type: "number", value: String(value) });
  input.addEventListener("change", () => {
    const next = Number(input.value);
    if (Number.isFinite(next)) onChange(next);
  });
  return input;
}

const NOTE_COLORS: ReadonlyArray<[string, string]> = [["yellow", "黄"], ["blue", "青"], ["green", "緑"], ["pink", "ピンク"]];

function noteColorSelect(controller: CanvasController, object: CanvasObject): HTMLSelectElement {
  const select = document.createElement("select");
  select.id = "note-color";
  for (const [value, label] of NOTE_COLORS) select.append(new Option(label, value, false, object.color === value));
  select.addEventListener("change", () => controller.apply(updateFields(controller.state, object.id, { color: select.value })));
  return select;
}
