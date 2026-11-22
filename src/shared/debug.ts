import type { PaneName } from "./protocol.js";

export type DebugControlDef =
  | { type: "button"; label: string }
  | { type: "slider"; label: string; min: number; max: number; step: number; value: number; unit?: string }
  | { type: "toggle"; label: string; value: boolean };
export type DebugPanelDef = { name: string; controls: DebugControlDef[] };
export type DebugValue = number | boolean;

export type DebugStoredControl =
  | { type: "slider"; default: number; linked: boolean; before: number; after: number; unit?: string; min: number; max: number; step: number }
  | { type: "toggle"; default: boolean; linked: true; before: boolean; after: boolean };
export type DebugValues = Record<string, Record<string, DebugStoredControl>>;
export type MergedControl = { def: DebugControlDef; panes: PaneName[] };
export type MergedPanel = { name: string; controls: MergedControl[] };

export function mergePanels(before: DebugPanelDef[], after: DebugPanelDef[]): MergedPanel[] {
  const result: MergedPanel[] = [];
  const index = new Map<string, MergedPanel>();
  for (const pane of ["before", "after"] as const) {
    const source = pane === "before" ? before : after;
    for (const panel of source) {
      let merged = index.get(panel.name);
      if (!merged) {
        merged = { name: panel.name, controls: [] };
        index.set(panel.name, merged);
        result.push(merged);
      }
      const controlIndex = new Map(merged.controls.map((item) => [item.def.label, item]));
      for (const def of panel.controls) {
        const existing = controlIndex.get(def.label);
        if (existing) {
          existing.def = def;
          if (!existing.panes.includes(pane)) existing.panes.push(pane);
        } else {
          const item = { def, panes: [pane] } as MergedControl;
          controlIndex.set(def.label, item);
          merged.controls.push(item);
        }
      }
    }
  }
  return result;
}

export function clampToSlider(def: Extract<DebugControlDef, { type: "slider" }>, value: number): number {
  if (!Number.isFinite(value)) return def.value;
  return Math.min(def.max, Math.max(def.min, value));
}

export function reconcileValues(stored: DebugValues, panels: MergedPanel[]): DebugValues {
  const next: DebugValues = { ...stored };
  for (const panel of panels) {
    const panelValues = { ...(next[panel.name] || {}) };
    for (const item of panel.controls) {
      const def = item.def;
      if (def.type === "slider") {
        const existing = panelValues[def.label];
        if (!existing || existing.type !== "slider" || existing.default !== def.value) {
          panelValues[def.label] = {
            type: "slider", default: def.value, linked: true,
            before: def.value, after: def.value, unit: def.unit,
            min: def.min, max: def.max, step: def.step
          };
        } else {
          panelValues[def.label] = {
            ...existing,
            unit: def.unit, min: def.min, max: def.max, step: def.step,
            before: clampToSlider(def, existing.before),
            after: clampToSlider(def, existing.after)
          };
        }
      } else if (def.type === "toggle") {
        const existing = panelValues[def.label];
        if (!existing || existing.type !== "toggle" || existing.default !== def.value) {
          panelValues[def.label] = { type: "toggle", default: def.value, linked: true, before: def.value, after: def.value };
        }
      }
    }
    next[panel.name] = panelValues;
  }
  return next;
}

export function setValue(values: DebugValues, panel: string, label: string, pane: PaneName | "both", value: DebugValue): DebugValues {
  const panelValues = values[panel];
  const control = panelValues?.[label];
  if (!control) return values;
  const nextPanel = { ...panelValues };
  if (control.type === "slider") {
    const numberValue = typeof value === "number" ? value : control.before;
    const current = { ...control };
    if (control.linked || pane === "both") {
      nextPanel[label] = { ...current, linked: true, before: numberValue, after: numberValue };
    } else {
      nextPanel[label] = { ...current, linked: false, [pane]: numberValue };
    }
  } else {
    const boolValue = typeof value === "boolean" ? value : control.before;
    nextPanel[label] = { ...control, linked: true, before: boolValue, after: boolValue };
  }
  return { ...values, [panel]: nextPanel };
}

export function setLinked(values: DebugValues, panel: string, label: string, linked: boolean): DebugValues {
  const control = values[panel]?.[label];
  if (!control) return values;
  const nextControl: DebugStoredControl = control.type === "slider"
    ? { ...control, linked, after: linked ? control.before : control.after }
    : { type: "toggle", default: control.default, linked: true, before: control.before, after: control.before };
  return { ...values, [panel]: { ...values[panel], [label]: nextControl } };
}

export function parseDebugValues(input: unknown): DebugValues {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("デバッグ値の形式が正しくありません");
  const root = input as Record<string, unknown>;
  if (Object.keys(root).length > 200) throw new Error("デバッグ値の形式が正しくありません");
  const result: DebugValues = {};
  for (const [panelName, controlsValue] of Object.entries(root)) {
    if (!panelName || panelName.length > 200 || !controlsValue || typeof controlsValue !== "object" || Array.isArray(controlsValue)) {
      throw new Error("デバッグ値の形式が正しくありません");
    }
    const controls = controlsValue as Record<string, unknown>;
    if (Object.keys(controls).length > 200) throw new Error("デバッグ値の形式が正しくありません");
    const parsedControls: Record<string, DebugStoredControl> = {};
    for (const [label, value] of Object.entries(controls)) {
      if (!label || label.length > 200 || !value || typeof value !== "object") throw new Error("デバッグ値の形式が正しくありません");
      const item = value as Record<string, unknown>;
      if (item.type === "slider") {
        if (!numberFields(item, ["default", "before", "after", "min", "max", "step"]) || typeof item.linked !== "boolean") {
          throw new Error("デバッグ値の形式が正しくありません");
        }
        if (item.unit !== undefined && typeof item.unit !== "string") throw new Error("デバッグ値の形式が正しくありません");
        parsedControls[label] = {
          type: "slider", default: item.default as number, linked: item.linked as boolean,
          before: item.before as number, after: item.after as number,
          unit: item.unit as string | undefined, min: item.min as number, max: item.max as number, step: item.step as number
        };
      } else if (item.type === "toggle") {
        if (typeof item.default !== "boolean" || typeof item.before !== "boolean" || typeof item.after !== "boolean" || item.linked !== true) {
          throw new Error("デバッグ値の形式が正しくありません");
        }
        parsedControls[label] = { type: "toggle", default: item.default, linked: true, before: item.before, after: item.after };
      } else {
        throw new Error("デバッグ値の形式が正しくありません");
      }
    }
    result[panelName] = parsedControls;
  }
  return result;
}

function numberFields(value: Record<string, unknown>, names: string[]): boolean {
  return names.every((name) => typeof value[name] === "number" && Number.isFinite(value[name]));
}
