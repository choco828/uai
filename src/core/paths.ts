import { existsSync } from "node:fs";
import { resolve, join, dirname } from "node:path";

export interface UaiPaths {
  root: string;
  uai: string;
  config: string;
  prototype: string;
  snapshots: string;
  runtime: string;
  state: string;
  instructions: string;
  portQueue: string;
  gitignore: string;
}

export function findProjectRoot(cwd: string): string | null {
  let current = resolve(cwd);
  while (true) {
    if (existsSync(join(current, ".uai", "config.json"))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function getPaths(root: string): UaiPaths {
  const uai = join(root, ".uai");
  return {
    root,
    uai,
    config: join(uai, "config.json"),
    prototype: join(uai, "prototype"),
    snapshots: join(uai, "snapshots"),
    runtime: join(uai, "runtime.json"),
    state: join(uai, "state.json"),
    instructions: join(uai, "instructions.json"),
    portQueue: join(uai, "port-queue.json"),
    gitignore: join(uai, ".gitignore")
  };
}
