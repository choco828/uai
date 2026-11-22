(function () {
  type ButtonDef = { type: "button"; label: string };
  type SliderDef = { type: "slider"; label: string; min: number; max: number; step: number; value: number; unit?: string };
  type ToggleDef = { type: "toggle"; label: string; value: boolean };
  type ControlDef = ButtonDef | SliderDef | ToggleDef;
  type PanelDef = { name: string; controls: ControlDef[] };

  const panels = new Map<string, PanelDef>();
  const handlers = new Map<string, Map<string, (value?: number | boolean) => void>>();
  let scheduled = false;

  function changed(): void {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      window.dispatchEvent(new CustomEvent("uai-debug-changed"));
    });
  }

  function panel(name: string) {
    if (typeof name !== "string") throw new Error("デバッグパネル名が正しくありません");
    const normalized = name.slice(0, 200);
    let current = panels.get(normalized);
    if (!current) {
      current = { name: normalized, controls: [] };
      panels.set(normalized, current);
      handlers.set(normalized, new Map());
    }
    function put(def: ControlDef, handler: (value?: number | boolean) => void): void {
      const index = current!.controls.findIndex((item) => item.label === def.label);
      if (index >= 0) current!.controls[index] = def;
      else current!.controls.push(def);
      handlers.get(normalized)!.set(def.label, handler);
    }
    const api = {
      button(label: string, callback: () => void) {
        if (typeof label !== "string") throw new Error("デバッグコントロール名が正しくありません");
        const def = { type: "button" as const, label: label.slice(0, 200) };
        put(def, () => callback());
        changed();
        return api;
      },
      slider(label: string, options: { min?: number; max?: number; step?: number; value?: number; unit?: string } = {}, callback: (value: number) => void) {
        const min = options.min ?? 0;
        const max = options.max ?? 100;
        const step = options.step ?? 1;
        const value = options.value ?? min;
        const def: SliderDef = { type: "slider", label: label.slice(0, 200), min, max, step, value, ...(options.unit ? { unit: options.unit } : {}) };
        put(def, (next) => callback(typeof next === "number" ? next : value));
        try { callback(value); } catch (cause) { console.error("デバッグスライダーの初期値を設定できませんでした", cause); }
        changed();
        return api;
      },
      toggle(label: string, value: boolean, callback: (value: boolean) => void) {
        const def: ToggleDef = { type: "toggle", label: label.slice(0, 200), value };
        put(def, (next) => callback(typeof next === "boolean" ? next : value));
        try { callback(value); } catch (cause) { console.error("デバッグトグルの初期値を設定できませんでした", cause); }
        changed();
        return api;
      }
    };
    return api;
  }

  window.uai = { panel };
  window.__uaiDebug = {
    panels,
    invoke(panelName, label, value) {
      const handler = handlers.get(panelName)?.get(label);
      if (!handler) return;
      try { handler(value); } catch (cause) { console.error("デバッグコントロールの実行に失敗しました", cause); }
    }
  };
})();
