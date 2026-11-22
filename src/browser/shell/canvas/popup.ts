// 右クリックメニューと、確認のポップオーバー(window.confirm は使わない)。

export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  separatorBefore?: boolean;
  key?: string;
}

export function closePopups(): void {
  document.querySelectorAll(".context-menu, .confirm-popover").forEach((element) => element.remove());
}

export function showContextMenu(x: number, y: number, items: ReadonlyArray<MenuItem>): void {
  closePopups();
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.setAttribute("role", "menu");
  for (const item of items) {
    if (item.separatorBefore) menu.append(Object.assign(document.createElement("hr"), { className: "menu-separator" }));
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.disabled = Boolean(item.disabled);
    button.textContent = item.label;
    if (item.key) {
      const key = document.createElement("kbd");
      key.textContent = item.key;
      button.append(key);
    }
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      closePopups();
      item.action();
    });
    menu.append(button);
  }
  document.body.append(menu);
  const size = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - size.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - size.height - 4))}px`;
  (menu.querySelector("button:not(:disabled)") as HTMLButtonElement | null)?.focus();
  closeOnOutside(menu);
}

export function confirmPopover(message: string, confirmLabel: string, onConfirm: () => void): void {
  closePopups();
  const popover = document.createElement("div");
  popover.className = "confirm-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-modal", "true");
  const text = document.createElement("p");
  text.textContent = message;
  const actions = document.createElement("div");
  actions.className = "confirm-actions";
  const cancel = Object.assign(document.createElement("button"), { type: "button", textContent: "キャンセル" });
  const ok = Object.assign(document.createElement("button"), { type: "button", textContent: confirmLabel, className: "primary" });
  ok.dataset.confirm = "ok";
  cancel.addEventListener("click", () => popover.remove());
  ok.addEventListener("click", () => { popover.remove(); onConfirm(); });
  actions.append(cancel, ok);
  popover.append(text, actions);
  document.body.append(popover);
  ok.focus();
  closeOnOutside(popover);
}

export function promptPopover(label: string, placeholder: string, onSubmit: (value: string) => void): void {
  closePopups();
  const popover = document.createElement("div");
  popover.className = "confirm-popover";
  popover.setAttribute("role", "dialog");
  popover.setAttribute("aria-modal", "true");
  const text = document.createElement("label");
  text.textContent = label;
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = placeholder;
  input.className = "prompt-input";
  text.append(input);
  const actions = document.createElement("div");
  actions.className = "confirm-actions";
  const cancel = Object.assign(document.createElement("button"), { type: "button", textContent: "キャンセル" });
  const ok = Object.assign(document.createElement("button"), { type: "button", textContent: "作成", className: "primary" });
  cancel.addEventListener("click", () => popover.remove());
  ok.addEventListener("click", () => { const value = input.value.trim(); if (value) { popover.remove(); onSubmit(value); } });
  input.addEventListener("keydown", (event) => { if (event.key === "Enter") ok.click(); });
  actions.append(cancel, ok);
  popover.append(text, actions);
  document.body.append(popover);
  input.focus();
  closeOnOutside(popover);
}

function closeOnOutside(element: HTMLElement): void {
  const close = (event: Event) => {
    if (!element.isConnected) return cleanup();
    if (event instanceof KeyboardEvent && event.key !== "Escape") return;
    if (event instanceof PointerEvent && element.contains(event.target as Node)) return;
    element.remove();
    cleanup();
  };
  const cleanup = () => {
    document.removeEventListener("pointerdown", close, true);
    document.removeEventListener("keydown", close, true);
    window.removeEventListener("blur", close);
  };
  // 開いたときのクリックで閉じないよう、次のタスクから受け付ける
  window.setTimeout(() => {
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", close);
  }, 0);
}
