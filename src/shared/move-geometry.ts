export type Rect = [number, number, number, number];
export type Guides = { vertical: number[]; horizontal: number[]; dx: number; dy: number };

export function insertionIndex(siblingRects: Rect[], pointer: number[], direction: "row" | "column"): number {
  const axis = direction === "row" ? 0 : 1;
  const size = direction === "row" ? 2 : 3;
  let index = 0;
  for (const rect of siblingRects) {
    const center = rect[axis] + rect[size] / 2;
    if (pointer[axis] <= center) break;
    index += 1;
  }
  return index;
}

export function findGuides(rect: Rect, parentRect: Rect, siblingRects: Rect[], threshold = 6): Guides & { x: number; y: number } {
  const xLines = [parentRect[0], parentRect[0] + parentRect[2] / 2, parentRect[0] + parentRect[2]];
  const yLines = [parentRect[1], parentRect[1] + parentRect[3] / 2, parentRect[1] + parentRect[3]];
  for (const sibling of siblingRects) {
    xLines.push(sibling[0], sibling[0] + sibling[2] / 2, sibling[0] + sibling[2]);
    yLines.push(sibling[1], sibling[1] + sibling[3] / 2, sibling[1] + sibling[3]);
  }
  const positionsX = [rect[0], rect[0] + rect[2] / 2, rect[0] + rect[2]];
  const positionsY = [rect[1], rect[1] + rect[3] / 2, rect[1] + rect[3]];
  const snap = (positions: number[], lines: number[]) => {
    for (let index = 0; index < positions.length; index += 1) {
      const line = lines.find((value) => Math.abs(positions[index] - value) <= threshold);
      if (line !== undefined) return { value: line - positions[index], line };
    }
    return { value: 0, line: undefined as number | undefined };
  };
  const sx = snap(positionsX, xLines);
  const sy = snap(positionsY, yLines);
  return {
    vertical: sx.line === undefined ? [] : [sx.line],
    horizontal: sy.line === undefined ? [] : [sy.line],
    dx: sx.value,
    dy: sy.value,
    x: rect[0] + sx.value,
    y: rect[1] + sy.value
  };
}

export function flexDirectionOf(display: string, flexDirection: string): "row" | "column" {
  return display === "flex" && flexDirection === "row" ? "row" : "column";
}

export interface DropTargetInput {
  candidateId: string | null;
  candidateTag: string;
  candidateParentId: string | null;
  originalParentId: string | null;
}

export function resolveDropTarget(input: DropTargetInput): { kind: "reorder" | "reparent"; parentId: string } | null {
  const nonContainer = new Set(["button", "a", "input", "select", "textarea", "img", "label", "span", "h1", "h2", "h3", "h4", "h5", "h6", "p"]);
  let candidateId = input.candidateId;
  const isNonContainer = candidateId !== null && nonContainer.has(input.candidateTag);
  if (isNonContainer) {
    candidateId = input.candidateParentId;
  }
  if (!candidateId || !input.originalParentId) return null;
  if (candidateId === input.originalParentId || (isNonContainer && input.candidateParentId === input.originalParentId)) {
    return { kind: "reorder", parentId: input.originalParentId };
  }
  return { kind: "reparent", parentId: candidateId };
}
