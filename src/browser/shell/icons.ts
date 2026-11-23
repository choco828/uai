// ボタンのアイコン(線画の SVG)。ボタンは data-icon と data-tip(名前)、必要なら data-key(ショートカット)を持つ。
// 名前は aria-label にも入れるので、画面読み上げとテストからは名前で見つけられる。

const PATHS: Record<string, string> = {
  pointer: '<path d="M6 3l12 9-5.5 1.2L15 20l-2.6 1.1-2.5-6.6L6 18z"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 013 0V11"/><path d="M11 10.5V4.5a1.5 1.5 0 013 0V11"/><path d="M14 10.5V6a1.5 1.5 0 013 0v7c0 4-2.5 7-6 7-2.5 0-4-1.3-5.5-3.5L3.8 13.6a1.4 1.4 0 012.2-1.7L8 14"/>',
  marquee: '<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.5"/>',
  bucket: '<path d="M5 11l7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15c0 1.4-.9 2.5-2 2.5s-2-1.1-2-2.5 2-4 2-4 2 2.6 2 4z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  layers: '<path d="M12 4l9 5-9 5-9-5z"/><path d="M3 14l9 5 9-5"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  "eye-off": '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z" opacity=".35"/><path d="M4 4l16 16"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 017.5-2"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  "link-off": '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" opacity=".35"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" opacity=".35"/><path d="M4 4l16 16"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  step: '<path d="M6 5l9 7-9 7z"/><path d="M18 5v14"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  gauge: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-6"/>',
  record: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" stroke="none"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l2-3h4l2 3"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  front: '<rect x="9" y="9" width="11" height="11" rx="1" fill="currentColor" fill-opacity=".35"/><path d="M15 5H5v10"/>',
  back: '<rect x="4" y="4" width="11" height="11" rx="1"/><path d="M9 19h11V9"/>',
  dropper: '<path d="M14 4l6 6-2 2-6-6z"/><path d="M13 7l-8 8v4h4l8-8"/>',
  pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path d="M14 6l4 4"/>',
  eraser: '<path d="M8 20h12"/><path d="M4 15l9-9 6 6-7 7H7z"/><path d="M9 10l6 6"/>',
  note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 8"/>',
  zoom: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'
};

export function iconSvg(name: string): string {
  const body = PATHS[name] ?? PATHS.box;
  return `<svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** ボタンをアイコンだけの見た目にする。tip はツールチップと aria-label に使う */
export function setIcon(button: HTMLElement, name: string, tip: string, key?: string): void {
  button.dataset.icon = name;
  button.dataset.tip = tip;
  if (key) button.dataset.key = key;
  else delete button.dataset.key;
  button.setAttribute("aria-label", key ? `${tip} (${key})` : tip);
  button.removeAttribute("title");
  const badge = button.querySelector(".icon-badge");
  button.innerHTML = iconSvg(name);
  if (badge) button.append(badge);
  button.classList.add("icon-button");
}

/** data-icon を持つボタンをまとめてアイコンにする(HTML に書いたボタン用) */
export function decorateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-icon][data-tip]").forEach((button) => {
    setIcon(button, button.dataset.icon as string, button.dataset.tip as string, button.dataset.key);
  });
}

/** アイコンの右下に小さい数字を出す(指示の件数など)。0 なら隠す */
export function setBadge(button: HTMLElement, count: number): void {
  let badge = button.querySelector<HTMLElement>(".icon-badge");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "icon-badge";
    button.append(badge);
  }
  badge.textContent = String(count);
  badge.hidden = count <= 0;
  button.dataset.count = String(count);
}
