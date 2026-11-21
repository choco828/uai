import type { Page } from "playwright";
import type { CollectedState } from "../../shared/eval-diff.js";

export async function collectState(page: Page): Promise<CollectedState> {
  return page.evaluate(async () => {
    const runtimeModule = "/browser/runtime/describe-dom.js";
    const diffModule = "/shared/eval-diff.js";
    const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<Record<string, unknown>>;
    const dom = await load(runtimeModule) as unknown as typeof import("../../browser/runtime/describe-dom.js");
    const calc = await load(diffModule) as unknown as typeof import("../../shared/eval-diff.js");
    const width = window.innerWidth;
    const height = window.innerHeight;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-uai-id]"));
    const elements = nodes.map((node) => {
      const described = dom.describeElement(node);
      const rect = node.getBoundingClientRect();
      return { ...described, id: node.dataset.uaiId || "", visible: rect.width * rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < width && rect.top < height };
    });
    const issues = [
      ...overflowIssues(), ...overlapIssues(), ...contrastIssues(), ...tapIssues(), ...offscreenIssues()
    ];
    const animations = document.getAnimations().map((animation) => {
      const effect = animation.effect as KeyframeEffect | null;
      const target = effect?.target instanceof Element ? effect.target : null;
      const timing = effect?.getTiming();
      const css = animation as Animation & { animationName?: string };
      return {
        id: target?.closest<HTMLElement>("[data-uai-id]")?.dataset.uaiId,
        property: effect?.getKeyframes()[0] ? Object.keys(effect.getKeyframes()[0]).filter((key) => !["offset", "easing", "composite"].includes(key)).join(",") : css.animationName || "animation",
        duration: typeof timing?.duration === "number" ? timing.duration : 0,
        easing: String(timing?.easing || "linear")
      };
    });
    return { elements, issues, animations, viewport: { width, height } };

    function overflowIssues() {
      return nodes.flatMap((node) => {
        const style = getComputedStyle(node);
        const horizontal = node.scrollWidth > node.clientWidth + 1;
        const vertical = node.scrollHeight > node.clientHeight + 1;
        const clipped = (horizontal && ["hidden", "clip"].includes(style.overflowX)) || (vertical && ["hidden", "clip"].includes(style.overflowY));
        const ellipsis = style.textOverflow === "ellipsis" && horizontal;
        return clipped || ellipsis ? [{ kind: "overflow", id: node.dataset.uaiId || "", detail: ellipsis ? "テキストが省略されています" : "内容が領域からはみ出しています" }] : [];
      });
    }
    function overlapIssues() {
      const leaves = nodes.filter((node) => !node.querySelector("[data-uai-id]"));
      const found: Array<{ kind: string; id: string; detail: string }> = [];
      for (let i = 0; i < leaves.length; i += 1) for (let j = i + 1; j < leaves.length; j += 1) {
        const a = leaves[i]; const b = leaves[j];
        if (a.contains(b) || b.contains(a)) continue;
        const amount = calc.overlapRatio(tuple(a), tuple(b));
        if (amount > 0.1) found.push({ kind: "overlap", id: b.dataset.uaiId || "", detail: `${a.dataset.uaiId} と重なっています` });
      }
      return found;
    }
    function contrastIssues() {
      return nodes.flatMap((node) => {
        if (!node.textContent?.trim()) return [];
        const style = getComputedStyle(node);
        let ancestor: HTMLElement | null = node;
        let background = "rgb(255, 255, 255)";
        while (ancestor) {
          const value = getComputedStyle(ancestor).backgroundColor;
          if ((calc.parseColor(value)?.a ?? 0) >= 0.999) { background = value; break; }
          ancestor = ancestor.parentElement;
        }
        const size = Number.parseFloat(style.fontSize) || 16;
        const bold = Number.parseInt(style.fontWeight, 10) >= 700;
        const minimum = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
        const amount = calc.contrastRatio(style.color, background);
        return amount < minimum ? [{ kind: "contrast", id: node.dataset.uaiId || "", detail: `コントラスト比 ${amount.toFixed(1)}(基準 ${minimum})` }] : [];
      });
    }
    function tapIssues() {
      return nodes.flatMap((node) => {
        if (!node.matches("button,a,input,select,textarea,[role=button]")) return [];
        const rect = node.getBoundingClientRect();
        return rect.width < 48 || rect.height < 48 ? [{ kind: "tapTarget", id: node.dataset.uaiId || "", detail: `${Math.round(rect.width)}×${Math.round(rect.height)}(基準 48)` }] : [];
      });
    }
    function offscreenIssues() {
      return nodes.flatMap((node) => {
        const rect = node.getBoundingClientRect();
        return rect.left < -1 || rect.right > width + 1 ? [{ kind: "offscreen", id: node.dataset.uaiId || "", detail: "画面の横方向からはみ出しています" }] : [];
      });
    }
    function tuple(node: HTMLElement): [number, number, number, number] {
      const rect = node.getBoundingClientRect();
      return [rect.left, rect.top, rect.width, rect.height];
    }
  });
}
