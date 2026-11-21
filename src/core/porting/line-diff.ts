type Operation = { kind: "context" | "add" | "remove"; line: string; oldLine: number; newLine: number };
export const LARGE_FILE_NOTICE = "大きすぎるため省略";

export function lineDiff(oldText: string, newText: string, context = 2): string {
  const before = splitLines(oldText);
  const after = splitLines(newText);
  if (before.length > 3000 || after.length > 3000) return LARGE_FILE_NOTICE;
  if (oldText === newText) return "";
  const operations = buildOperations(before, after);
  return makeHunks(operations, context).join("\n");
}

function splitLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  if (normalized.endsWith("\n")) lines.pop();
  return lines;
}

function buildOperations(before: string[], after: string[]): Operation[] {
  const width = after.length + 1;
  const table = new Uint32Array((before.length + 1) * width);
  for (let i = before.length - 1; i >= 0; i -= 1) for (let j = after.length - 1; j >= 0; j -= 1) {
    table[i * width + j] = before[i] === after[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  }
  const operations: Operation[] = [];
  let i = 0; let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      operations.push({ kind: "context", line: before[i], oldLine: i + 1, newLine: j + 1 }); i += 1; j += 1;
    } else if (j < after.length && (i === before.length || table[i * width + j + 1] > table[(i + 1) * width + j])) {
      operations.push({ kind: "add", line: after[j], oldLine: i + 1, newLine: j + 1 }); j += 1;
    } else {
      operations.push({ kind: "remove", line: before[i], oldLine: i + 1, newLine: j + 1 }); i += 1;
    }
  }
  return operations;
}

function makeHunks(operations: Operation[], context: number): string[] {
  const changed = operations.map((operation, index) => operation.kind === "context" ? -1 : index).filter((index) => index >= 0);
  const ranges: Array<[number, number]> = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(operations.length, index + context + 1);
    const previous = ranges[ranges.length - 1];
    if (previous && start <= previous[1]) previous[1] = end;
    else ranges.push([start, end]);
  }
  return ranges.map(([start, end]) => renderHunk(operations, start, end));
}

function renderHunk(operations: Operation[], start: number, end: number): string {
  const block = operations.slice(start, end);
  const oldBefore = operations.slice(0, start).filter((item) => item.kind !== "add").length;
  const newBefore = operations.slice(0, start).filter((item) => item.kind !== "remove").length;
  const oldCount = block.filter((item) => item.kind !== "add").length;
  const newCount = block.filter((item) => item.kind !== "remove").length;
  const oldStart = oldCount ? oldBefore + 1 : oldBefore;
  const newStart = newCount ? newBefore + 1 : newBefore;
  const lines = block.map((item) => `${item.kind === "add" ? "+" : item.kind === "remove" ? "-" : " "}${item.line}`);
  return `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n${lines.join("\n")}`;
}
