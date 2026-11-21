import type { Page } from "playwright";
import type { EvalIssue, CollectedState } from "../../shared/eval-diff.js";

export async function collectState(page: Page): Promise<CollectedState> {
  const helpers = {
    overflow: collectOverflow.toString(), overlaps: collectOverlaps.toString(), contrast: collectContrast.toString(),
    tapTargets: collectTapTargets.toString(), offscreen: collectOffscreen.toString(),
    describe: describeElementInPage.toString(), animation: describeAnimation.toString()
  };
  return page.evaluate(async (sources) => {
    const dynamicImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<Record<string, unknown>>;
    const dom = await dynamicImport("/browser/runtime/describe-dom.js") as unknown as typeof import("../../browser/runtime/describe-dom.js");
    const calc = await dynamicImport("/shared/eval-diff.js") as unknown as typeof import("../../shared/eval-diff.js");
    const invoke = (source: string) => new Function(`return (${source})`)() as (...args: unknown[]) => unknown;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-uai-id]"));
    const width = window.innerWidth; const height = window.innerHeight;
    const describe = invoke(sources.describe) as (node: HTMLElement, describeElement: typeof dom.describeElement, width: number, height: number) => ReturnType<typeof dom.describeElement> & { id: string; visible: boolean };
    const describeAnimation = invoke(sources.animation) as (animation: Animation) => CollectedState["animations"][number];
    const issueList = (name: string, ...args: unknown[]) => (invoke(sources[name as keyof typeof sources]) as (...values: unknown[]) => EvalIssue[])(...args);
    const elements = nodes.map((node) => describe(node, dom.describeElement, width, height));
    const issues = [issueList("overflow", nodes), issueList("overlaps", nodes, calc.overlapRatio), issueList("contrast", nodes, calc.contrastRatio, calc.parseColor), issueList("tapTargets", nodes), issueList("offscreen", nodes, width)].flat();
    const animations = document.getAnimations().map(describeAnimation);
    return { elements, issues, animations, viewport: { width, height } };
  }, helpers);
}

function describeElementInPage(node: HTMLElement, describeElement: (element: Element) => object, width: number, height: number) {
  const described = describeElement(node);
  const rect = node.getBoundingClientRect();
  return { ...described, id: node.dataset.uaiId || "", visible: rect.width * rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < width && rect.top < height };
}

function describeAnimation(animation: Animation) {
  const effect = animation.effect as KeyframeEffect | null;
  const target = effect?.target instanceof Element ? effect.target : null;
  const timing = effect?.getTiming();
  const css = animation as Animation & { animationName?: string };
  const frames = effect?.getKeyframes()[0];
  const property = frames ? Object.keys(frames).filter((key) => !["offset", "easing", "composite"].includes(key)).join(",") : css.animationName || "animation";
  return { id: target?.closest<HTMLElement>("[data-uai-id]")?.dataset.uaiId, property, duration: typeof timing?.duration === "number" ? timing.duration : 0, easing: String(timing?.easing || "linear") };
}

function collectOverflow(nodes: HTMLElement[]): EvalIssue[] {
  return nodes.flatMap((node) => {
    const style = getComputedStyle(node);
    const horizontal = node.scrollWidth > node.clientWidth + 1;
    const vertical = node.scrollHeight > node.clientHeight + 1;
    const clipped = (horizontal && ["hidden", "clip"].includes(style.overflowX)) || (vertical && ["hidden", "clip"].includes(style.overflowY));
    const ellipsis = style.textOverflow === "ellipsis" && horizontal;
    return clipped || ellipsis ? [{ kind: "overflow", id: node.dataset.uaiId || "", detail: ellipsis ? "テキストが省略されています" : "内容が領域からはみ出しています" }] : [];
  });
}

function collectOverlaps(nodes: HTMLElement[], ratio: (a: [number, number, number, number], b: [number, number, number, number]) => number): EvalIssue[] {
  const leaves = nodes.filter((node) => !node.querySelector("[data-uai-id]"));
  const issues: EvalIssue[] = [];
  for (let i = 0; i < leaves.length; i += 1) for (let j = i + 1; j < leaves.length; j += 1) {
    const a = leaves[i]; const b = leaves[j];
    if (a.contains(b) || b.contains(a)) continue;
    const rectA = a.getBoundingClientRect(); const rectB = b.getBoundingClientRect();
    const boxA: [number, number, number, number] = [rectA.left, rectA.top, rectA.width, rectA.height];
    const boxB: [number, number, number, number] = [rectB.left, rectB.top, rectB.width, rectB.height];
    if (ratio(boxA, boxB) > 0.1) issues.push({ kind: "overlap", id: b.dataset.uaiId || "", detail: `${a.dataset.uaiId} と重なっています` });
  }
  return issues;
}

function collectContrast(nodes: HTMLElement[], contrast: (fg: string, bg: string) => number, parseColor: (value: string) => { a: number } | null): EvalIssue[] {
  return nodes.flatMap((node) => {
    if (!node.textContent?.trim()) return [];
    const style = getComputedStyle(node);
    let ancestor: HTMLElement | null = node;
    let background = "rgb(255, 255, 255)";
    while (ancestor) {
      const value = getComputedStyle(ancestor).backgroundColor;
      if ((parseColor(value)?.a ?? 0) >= 0.999) { background = value; break; }
      ancestor = ancestor.parentElement;
    }
    const size = Number.parseFloat(style.fontSize) || 16;
    const bold = Number.parseInt(style.fontWeight, 10) >= 700;
    const minimum = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    const amount = contrast(style.color, background);
    return amount < minimum ? [{ kind: "contrast", id: node.dataset.uaiId || "", detail: `コントラスト比 ${amount.toFixed(1)}(基準 ${minimum})` }] : [];
  });
}

function collectTapTargets(nodes: HTMLElement[]): EvalIssue[] {
  return nodes.flatMap((node) => {
    if (!node.matches("button,a,input,select,textarea,[role=button]")) return [];
    const rect = node.getBoundingClientRect();
    return rect.width < 48 || rect.height < 48 ? [{ kind: "tapTarget", id: node.dataset.uaiId || "", detail: `${Math.round(rect.width)}×${Math.round(rect.height)}(基準 48)` }] : [];
  });
}

function collectOffscreen(nodes: HTMLElement[], width: number): EvalIssue[] {
  return nodes.flatMap((node) => {
    const rect = node.getBoundingClientRect();
    return rect.left < -1 || rect.right > width + 1 ? [{ kind: "offscreen", id: node.dataset.uaiId || "", detail: "画面の横方向からはみ出しています" }] : [];
  });
}

