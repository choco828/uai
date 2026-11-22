import type { DebugPanelDef, DebugValue } from "../../shared/debug.js";

declare global {
  interface Window {
    uai: { panel(name: string): { button(label: string, callback: () => void): unknown; slider(label: string, options: { min?: number; max?: number; step?: number; value?: number; unit?: string }, callback: (value: number) => void): unknown; toggle(label: string, value: boolean, callback: (value: boolean) => void): unknown } };
    __uaiDebug: {
      panels: Map<string, DebugPanelDef>;
      invoke(panel: string, label: string, value?: DebugValue): void;
    };
  }
}

export {};
