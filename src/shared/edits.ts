export type ColorProperty = "background-color" | "color" | "border-color";

export type Edit =
  | { kind: "bucket"; scope: "element"; id: string; property: ColorProperty; from: string; to: string }
  | { kind: "bucket"; scope: "token"; token: string; property: ColorProperty; from: string; to: string; id?: string }
  | { kind: "reorder"; id: string; parentId: string; fromIndex: number; toIndex: number }
  | { kind: "offset"; id: string; dx: number; dy: number }
  | { kind: "reparent"; id: string; fromParentId: string; toParentId: string; index: number };

export function describeEdit(edit: Edit): string {
  if (edit.kind === "bucket") {
    if (edit.scope === "element") return `${edit.id} の${edit.property === "background-color" ? "背景色" : edit.property === "color" ? "文字色" : "枠線色"}を ${edit.to} に変更(要素)`;
    const label = edit.property === "background-color" ? "背景色" : edit.property === "color" ? "文字色" : "枠線色";
    return `トークン ${edit.token} を ${edit.to} に変更(色: ${label})`;
  }
  if (edit.kind === "reorder") return `${edit.id} を並べ替え(${edit.fromIndex + 1} 番目 → ${edit.toIndex + 1} 番目)`;
  if (edit.kind === "offset") {
    const horizontal = edit.dx >= 0 ? `右に ${edit.dx}px` : `左に ${Math.abs(edit.dx)}px`;
    return `${edit.id} を${horizontal}、下に ${edit.dy}pxずらす`;
  }
  return `${edit.id} を ${edit.toParentId} の ${edit.index + 1} 番目へ移動`;
}

export function mergeEdits(edits: Edit[], next: Edit): Edit[] {
  const target = (edit: Edit): string => {
    if (edit.kind === "bucket") return edit.scope === "element" ? `bucket:${edit.id}:${edit.property}` : `bucket:${edit.token}:${edit.property}`;
    return `${edit.kind}:${edit.id}`;
  };
  const key = target(next);
  return [...edits.filter((edit) => target(edit) !== key), next];
}

export function snapToGrid(value: number, grid = 4): number {
  return Math.round(value / grid) * grid;
}
