// data-tip を持つ要素にカーソルを合わせる(またはキーボードで選ぶ)と、少し遅れて名前とショートカットを出す。

const DELAY_MS = 350;
const GAP_PX = 8;

export function installTooltips(): void {
  const tip = document.createElement("div");
  tip.id = "tooltip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  document.body.append(tip);
  let timer: number | undefined;
  let current: HTMLElement | null = null;

  const hide = () => {
    window.clearTimeout(timer);
    current = null;
    tip.hidden = true;
  };
  const show = (target: HTMLElement) => {
    window.clearTimeout(timer);
    current = target;
    timer = window.setTimeout(() => {
      if (current !== target || !target.isConnected) return;
      render(tip, target);
      place(tip, target);
    }, DELAY_MS);
  };

  document.addEventListener("pointerover", (event) => {
    const target = (event.target as Element | null)?.closest<HTMLElement>("[data-tip]");
    if (target && target !== current) show(target);
    if (!target && current) hide();
  });
  document.addEventListener("focusin", (event) => {
    const target = (event.target as Element | null)?.closest<HTMLElement>("[data-tip]");
    if (target && target.matches(":focus-visible")) show(target);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") hide(); });
  window.addEventListener("blur", hide);
}

function render(tip: HTMLElement, target: HTMLElement): void {
  tip.replaceChildren();
  const name = document.createElement("span");
  name.textContent = target.dataset.tip ?? "";
  tip.append(name);
  if (target.dataset.key) {
    const key = document.createElement("kbd");
    key.textContent = target.dataset.key;
    tip.append(key);
  }
  tip.hidden = false;
}

function place(tip: HTMLElement, target: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  const size = tip.getBoundingClientRect();
  const side = target.closest("#tool-palette") ? "right" : rect.top < 80 ? "below" : "above";
  let left = side === "right" ? rect.right + GAP_PX : rect.left + rect.width / 2 - size.width / 2;
  let top = side === "right" ? rect.top + rect.height / 2 - size.height / 2 : side === "below" ? rect.bottom + GAP_PX : rect.top - size.height - GAP_PX;
  left = Math.max(4, Math.min(left, window.innerWidth - size.width - 4));
  top = Math.max(4, Math.min(top, window.innerHeight - size.height - 4));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
