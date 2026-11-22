import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, writeConfig } from "../src/core/config.js";
import { copyAfterToBefore } from "../src/core/sides.js";
import { adopt, reject } from "../src/core/adopt.js";
import { createInstruction, setInstructionStatus, readInstructions } from "../src/core/instructions.js";
import { readPortDiff, readPortQueue } from "../src/core/porting/queue.js";
import { mcpMarkPorted, mcpPortDiff, mcpPortQueue, mcpVerifyMapping } from "../src/core/porting/mcp-tools.js";

const roots: string[] = [];
async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-port-")); roots.push(root);
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeConfig(root, { ...DEFAULT_CONFIG, adopt: { gitCommit: false } });
  await writeFile(join(root, ".uai", "prototype", "index.html"), "<main>before</main>\n");
  return root;
}

afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("移植キュー", () => {
  it("採用時に差分と変更ファイル、done 指示を保存する", async () => {
    const root = await project();
    await copyAfterToBefore(root);
    const instruction = await createInstruction(root, { comment: "余白を調整", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 10, 10], elements: [] });
    await setInstructionStatus(root, instruction.id, "done");
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<main>after</main>\n");
    await writeFile(join(root, ".uai", "prototype", "new.css"), "body{color:red}");
    await adopt(root, "採用内容");
    const [entry] = await readPortQueue(root);
    expect(entry.diffFile).toContain(".uai/port/");
    expect(entry.files).toEqual([{ path: "index.html", status: "modified" }, { path: "new.css", status: "added" }]);
    expect(entry.instructions).toEqual([instruction.id]);
    expect((await readInstructions(root)).find((item) => item.id === instruction.id)?.status).toBe("adopted");
    expect(await readPortDiff(root, entry.id)).toContain("-<main>before</main>");
  });

  it("バイナリファイルは行差分にせず、変化だけを記録する", async () => {
    const root = await project();
    await writeFile(join(root, ".uai", "prototype", "icon.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
    await copyAfterToBefore(root);
    await writeFile(join(root, ".uai", "prototype", "icon.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x02]));
    await adopt(root, "アイコン変更");
    const [entry] = await readPortQueue(root);
    expect(entry.files).toEqual([{ path: "icon.png", status: "modified" }]);
    const diff = await readPortDiff(root, entry.id);
    expect(diff).toContain("バイナリファイルのため差分は省略");
    expect(diff).not.toContain("\u0000");
  });

  it("却下時は done だけ rejected にする", async () => {
    const root = await project();
    const done = await createInstruction(root, { comment: "完了済み", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 1, 1], elements: [] });
    const pending = await createInstruction(root, { comment: "保留", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 1, 1], elements: [] });
    await setInstructionStatus(root, done.id, "done"); await setInstructionStatus(root, pending.id, "in_progress");
    await copyAfterToBefore(root);
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<main>changed</main>");
    await reject(root);
    const items = await readInstructions(root);
    expect(items.find((item) => item.id === done.id)?.status).toBe("rejected");
    expect(items.find((item) => item.id === pending.id)?.status).toBe("in_progress");
  });

  it("移植済みを記録し、既定の MCP キューから外す", async () => {
    const root = await project();
    await copyAfterToBefore(root); await writeFile(join(root, ".uai", "prototype", "index.html"), "<main>adopted</main>"); await adopt(root);
    const [entry] = await mcpPortQueue(root);
    expect(entry.diff).toContain("index.html");
    expect(await mcpPortDiff(root, entry.id)).toContain("adopted");
    const updated = await mcpMarkPorted(root, entry.id, "反映済み");
    expect(updated).toMatchObject({ ported: true, note: "反映済み" });
    expect(await mcpPortQueue(root)).toEqual([]);
    expect(await mcpPortQueue(root, true)).toHaveLength(1);
    await expect(mcpMarkPorted(root, "unknown")).rejects.toThrow("見つかりません");
    await expect(readPortDiff(root, "unknown")).rejects.toThrow("差分が見つかりません");
  });

  it("壊れたキューは日本語のエラーにする", async () => {
    const root = await project(); await writeFile(join(root, ".uai", "port-queue.json"), "{");
    await expect(readPortQueue(root)).rejects.toThrow("移植キューを読み込めませんでした");
  });

  it("verify MCP は日本語の対応表要約を返す", async () => {
    const root = await project();
    await writeFile(join(root, ".uai", "prototype", "index.html"), '<b data-uai-id="missing" data-uai-target="absent.ts"></b>');
    expect(await mcpVerifyMapping(root)).toContain("未検出 (missing) 1 件");
  });
});
