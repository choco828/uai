import { existsSync } from "node:fs";
import { resolve, join, dirname } from "node:path";

export interface UaiPaths {
  root: string;
  uai: string;
  config: string;
  prototype: string;
  before: string;
  backups: string;
  checkpoints: string;
  checkpointsIndex: string;
  snapshots: string;
  runtime: string;
  state: string;
  instructions: string;
  portQueue: string;
  debugValues: string;
  gitignore: string;
  adopted: string;
  canvas: string;
  canvasAssets: string;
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
    before: join(uai, "before"),
    backups: join(uai, "backups"),
    checkpoints: join(uai, "checkpoints"),
    checkpointsIndex: join(uai, "checkpoints", "index.json"),
    snapshots: join(uai, "snapshots"),
    runtime: join(uai, "runtime.json"),
    state: join(uai, "state.json"),
    instructions: join(uai, "instructions.json"),
    portQueue: join(uai, "port-queue.json"),
    debugValues: join(uai, "debug-values.json"),
    gitignore: join(uai, ".gitignore"),
    adopted: join(uai, "adopted"),
    canvas: join(uai, "canvas.json"),
    canvasAssets: join(uai, "canvas-assets")
  };
}
