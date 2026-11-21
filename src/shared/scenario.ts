import { parse, stringify } from "yaml";
import { z } from "zod";

const safePath = z.string().min(1).max(200).refine((value) => !value.split(/[\\/]/).includes(".."), "パスに .. は使えません");
const stepSchema = z.union([
  z.object({ click: z.string().min(1) }).strict(),
  z.object({ wait: z.number().int().min(0).max(5000) }).strict(),
  z.object({ capture: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/) }).strict(),
  z.object({ input: z.object({ id: z.string().min(1), value: z.string() }).strict() }).strict(),
  z.object({ check: z.object({ id: z.string().min(1), checked: z.boolean() }).strict() }).strict(),
  z.object({ key: z.string().min(1).max(32) }).strict(),
  z.object({ scroll: z.object({ id: z.string().min(1).optional(), top: z.number().min(0).max(1) }).strict() }).strict(),
  z.object({ navigate: safePath }).strict()
]);

export type Step = z.infer<typeof stepSchema>;
export interface Scenario { name: string; device?: string; start: string; steps: Step[] }
export interface RecordEvent {
  kind: "click" | "input" | "change" | "keydown" | "navigated" | "capture";
  id?: string; value?: string; checked?: boolean; key?: string; path?: string; name?: string; t: number;
}

const namePattern = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function parseScenario(yamlText: string): Scenario {
  let raw: unknown;
  try { raw = parse(yamlText); }
  catch (cause) { throw new Error(`シナリオ YAML を読み込めません: ${cause instanceof Error ? cause.message : String(cause)}`); }
  const rootSchema = z.object({
    name: z.string().regex(namePattern, "名前は小文字英数字とハイフンで指定してください"),
    device: z.string().min(1).optional(),
    start: safePath.default("index.html"),
    steps: z.array(z.unknown()).default([])
  }).strict();
  const base = rootSchema.safeParse(raw);
  if (!base.success) throw new Error(`シナリオの設定が正しくありません: ${base.error.issues[0]?.message || "内容を確認してください"}`);
  const steps: Step[] = base.data.steps.map((step, index) => {
    const parsed = stepSchema.safeParse(step);
    if (!parsed.success) throw new Error(`${index + 1} 番目のステップが正しくありません: ${parsed.error.issues[0]?.message || "内容を確認してください"}`);
    return parsed.data;
  });
  if (!steps.some((step) => "capture" in step)) steps.push({ capture: "end" });
  return { name: base.data.name, ...(base.data.device ? { device: base.data.device } : {}), start: base.data.start, steps };
}

export function stringifyScenario(scenario: Scenario): string {
  return stringify({ name: scenario.name, ...(scenario.device ? { device: scenario.device } : {}), start: scenario.start, steps: scenario.steps });
}

export function recordToSteps(events: RecordEvent[]): Step[] {
  const steps: Step[] = [];
  let previousTime: number | undefined;
  let lastEvent: RecordEvent | undefined;
  for (const event of events) {
    const step = eventToStep(event);
    if (!step) continue;
    const gap = previousTime === undefined ? 0 : event.t - previousTime;
    const mergeInput = event.kind === "input" && lastEvent?.kind === "input" && lastEvent.id === event.id;
    if (gap > 300 && !mergeInput) steps.push({ wait: Math.min(gap, 2000) });
    if (mergeInput) replaceLastInput(steps, step, event.id!);
    else steps.push(step);
    previousTime = event.t;
    lastEvent = event;
  }
  return steps;
}

function replaceLastInput(steps: Step[], step: Step, id: string): void {
  let index = steps.length - 1;
  if (index >= 0 && "wait" in steps[index]) index -= 1;
  const previous = steps[index];
  if (previous && "input" in previous && previous.input.id === id) steps[index] = step;
  else steps.push(step);
}

function eventToStep(event: RecordEvent): Step | null {
  if (event.kind !== "navigated" && event.kind !== "capture" && !event.id) return null;
  if (event.kind === "click") return { click: event.id! };
  if (event.kind === "input") return { input: { id: event.id!, value: event.value || "" } };
  if (event.kind === "change") return { check: { id: event.id!, checked: Boolean(event.checked) } };
  if (event.kind === "keydown") return event.key ? { key: event.key } : null;
  if (event.kind === "navigated") return event.path ? { navigate: event.path } : null;
  if (event.kind === "capture") return { capture: event.name || "capture" };
  return null;
}
