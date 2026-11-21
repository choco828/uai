import { readFile, writeFile, mkdir } from "node:fs/promises";
import { z } from "zod";
import { getPaths } from "./paths.js";

export const UaiConfigSchema = z.object({
  version: z.literal(1),
  target: z.enum(["unity-ugui", "unity-uitk", "compose", "web"]),
  defaultDevice: z.string(),
  snapshots: z.object({ max: z.number().int().positive() }),
  adopt: z.object({ gitCommit: z.boolean() }),
  evaluation: z.object({
    level1MaxPairs: z.number().int().nonnegative(),
    tokenBudget: z.number().int().positive(),
    delegateToSubagent: z.boolean()
  })
});

export type UaiConfig = z.infer<typeof UaiConfigSchema>;

export const DEFAULT_CONFIG: UaiConfig = {
  version: 1,
  target: "web",
  defaultDevice: "pixel8",
  snapshots: { max: 20 },
  adopt: { gitCommit: true },
  evaluation: { level1MaxPairs: 4, tokenBudget: 8000, delegateToSubagent: true }
};

export async function loadConfig(root: string): Promise<UaiConfig> {
  try {
    const text = await readFile(getPaths(root).config, "utf8");
    return UaiConfigSchema.parse(JSON.parse(text));
  } catch (cause) {
    throw new Error(`設定ファイル .uai/config.json を読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function writeConfig(root: string, config: UaiConfig): Promise<void> {
  const paths = getPaths(root);
  await mkdir(paths.uai, { recursive: true });
  await writeFile(paths.config, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}
