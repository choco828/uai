import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { ensureBefore } from "../src/core/sides.js";
import { adopt } from "../src/core/adopt.js";
import {
  createCheckpoint, deleteCheckpoint, ensureInitialCheckpoint, listCheckpoints, resolveBeforeDir, selectBeforeCheckpoint
} from "../src/core/checkpoints.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function setupProject(maxSnapshots = 20): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "uai-cp-"));
  roots.push(dir);
  await mkdir(join(dir, ".uai", "prototype"), { recursive: true });
  await writeConfig(dir, { ...DEFAULT_CONFIG, snapshots: { max: maxSnapshots }, adopt: { gitCommit: false } });
  await writeFile(join(dir, ".uai", "prototype", "index.html"), "<h1>v1</h1>", "utf8");
  await ensureBefore(dir);
  return dir;
}

describe("checkpoints", () => {
  it("初期状態を 1 回だけ自動作成し、手動保存・切り替え・削除ができる", async () => {
    const root = await setupProject();
    const first = await ensureInitialCheckpoint(root);
    expect(first.items).toHaveLength(1);
    expect(first.items[0].name).toBe("初期状態");
    expect(first.activeBeforeId).toBeNull();

    const again = await ensureInitialCheckpoint(root);
    expect(again.items).toHaveLength(1);

    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>v2</h1>", "utf8");
    const saved = await createCheckpoint(root, { name: "タブ変更前", from: "after", source: "manual" });
    expect(saved.name).toBe("タブ変更前");

    const selected = await selectBeforeCheckpoint(root, saved.id);
    expect(selected.activeBeforeId).toBe(saved.id);
    const beforeDir = await resolveBeforeDir(root);
    expect(await readFile(join(beforeDir, "index.html"), "utf8")).toBe("<h1>v2</h1>");

    const deleted = await deleteCheckpoint(root, saved.id);
    expect(deleted.activeChanged).toBe(true);
    expect(deleted.state.activeBeforeId).toBeNull();
    expect(await readFile(join(await resolveBeforeDir(root), "index.html"), "utf8")).toBe("<h1>v1</h1>");

    const gitignore = await readFile(join(root, ".uai", ".gitignore"), "utf8");
    expect(gitignore).toContain("checkpoints/");
  });

  it("after 確定で自動チェックポイントを作り、過去チェックポイント選択中に before 確定すると復元できる", async () => {
    const root = await setupProject();
    const initial = await ensureInitialCheckpoint(root);
    const v1Id = initial.items[0].id;

    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>v2</h1>", "utf8");
    await adopt(root, { side: "after", summary: "ヘッダー更新" });
    const afterAdopt = await listCheckpoints(root);
    expect(afterAdopt.items.some((item) => item.name === "ヘッダー更新" && item.source === "adopt")).toBe(true);
    expect(afterAdopt.activeBeforeId).toBeNull();

    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>v3</h1>", "utf8");
    await selectBeforeCheckpoint(root, v1Id);
    await adopt(root, { side: "before" });

    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toBe("<h1>v1</h1>");
    expect(await readFile(join(root, ".uai", "before", "index.html"), "utf8")).toBe("<h1>v1</h1>");
    expect((await listCheckpoints(root)).activeBeforeId).toBeNull();
  });

  it("不正 ID や存在しない ID を拒否し、自動チェックポイントだけ上限で整理する", async () => {
    const root = await setupProject(2);
    await expect(selectBeforeCheckpoint(root, "../bad")).rejects.toThrow("見つかりません");
    await expect(deleteCheckpoint(root, "../bad")).rejects.toThrow("正しくありません");
    await expect(deleteCheckpoint(root, "nonexistent")).rejects.toThrow("見つかりません");

    const manual = await createCheckpoint(root, { name: "手動保存", from: "after", source: "manual" });
    const a1 = await createCheckpoint(root, { name: "確定1", from: "after", source: "adopt" });
    await createCheckpoint(root, { name: "確定2", from: "after", source: "adopt" });
    await createCheckpoint(root, { name: "確定3", from: "after", source: "adopt" });

    const state = await listCheckpoints(root);
    expect(state.items.some((item) => item.id === manual.id)).toBe(true);
    expect(state.items.some((item) => item.id === a1.id)).toBe(false);
    expect(state.items.filter((item) => item.source === "adopt")).toHaveLength(2);
  });
});
