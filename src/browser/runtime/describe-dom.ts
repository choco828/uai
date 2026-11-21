import type { ElementInfo } from "../../shared/describe.js";
import { filterStyles, tokenize } from "../../shared/describe.js";

export function collectTokens(): Record<string, string> {
  const names = new Set<string>();
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule instanceof CSSStyleRule && rule.selectorText === ":root") {
            for (let index = 0; index < rule.style.length; index += 1) {
              const name = rule.style.item(index);
              if (name.startsWith("--")) names.add(name);
            }
          }
        }
      } catch {
        // 別オリジンのスタイルシートは読み飛ばす
      }
    }
  } catch {
    return {};
  }
  const result: Record<string, string> = {};
  const probe = document.createElement("span");
  probe.style.position = "fixed";
  probe.style.visibility = "hidden";
  document.body.append(probe);
  for (const name of names) {
    const declared = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    probe.style.color = `var(${name})`;
    const resolved = getComputedStyle(probe).color;
    result[name] = declared ? (resolved || declared).trim() : declared;
  }
  probe.remove();
  return result;
}

export function describeElement(el: Element): ElementInfo {
  const computed = getComputedStyle(el);
  const styles: Record<string, string> = {};
  for (const property of [
    "display", "position", "top", "left", "right", "bottom", "width", "height",
    "flex-direction", "justify-content", "align-items", "flex-wrap", "gap", "padding", "margin", "overflow",
    "color", "background-color", "font-size", "font-weight", "line-height", "text-align",
    "border", "border-radius", "box-shadow", "opacity", "transition", "animation"
  ]) styles[property] = computed.getPropertyValue(property).trim();
  const rect = el.getBoundingClientRect();
  const rawText = el.textContent?.replace(/\s+/g, " ").trim() || "";
  const text = rawText ? (rawText.length > 80 ? `${rawText.slice(0, 80)}…` : rawText) : undefined;
  return {
    id: el.getAttribute("data-uai-id") || undefined,
    target: el.getAttribute("data-uai-target") || undefined,
    tag: el.tagName.toLowerCase(),
    text,
    box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
    style: tokenize(filterStyles(styles, el.tagName.toLowerCase()), collectTokens())
  };
}

export function collectCandidates(): Array<{ info: ElementInfo; depth: number }> {
  return Array.from(document.querySelectorAll("[data-uai-id]")).map((element) => {
      let depth = 0;
      let parent = element.parentElement;
      while (parent) { depth += 1; parent = parent.parentElement; }
      return { info: describeElement(element), depth };
    });
}
