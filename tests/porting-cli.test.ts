import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { verifyCommand } from "../src/core/porting/cli.js";

const roots: string[] = [];
async function root(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "uai-cli-verify-")); roots.push(path);
  await mkdir(join(path, ".uai", "prototype"), { recursive: true }); await writeConfig(path, DEFAULT_CONFIG);
  return path;
}
afterEach(async () => { await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

describe("uai verify", () => {
  it("対応表に問題がないと exit 0 を返す", async () => {
    const path = await root(); await writeFile(join(path, ".uai", "prototype", "index.html"), "<p>page</p>");
    const output: string[] = [];
    expect(await verifyCommand(path, (summary) => output.push(summary))).toBe(0);
    expect(output[0]).toContain("問題はありません");
  });
  it("missing または重複 ID があると exit 1 を返す", async () => {
    const path = await root();
    await writeFile(join(path, ".uai", "prototype", "index.html"), '<b data-uai-id="x" data-uai-target="missing.ts"></b><i data-uai-id="x" data-uai-target="missing.ts"></i>');
    expect(await verifyCommand(path, () => undefined)).toBe(1);
  });
  it("未初期化パスは日本語エラーにする", async () => {
    await expect(verifyCommand(tmpdir(), () => undefined)).rejects.toThrow("uai init を先に");
  });
});
