import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readInstructions, createInstruction, updateInstruction, deleteInstruction, writeInstructions, setInstructionStatus } from "../src/core/instructions.js";
import { instructionToYaml, instructionsToYaml } from "../src/shared/instruction-yaml.js";
import type { Instruction } from "../src/core/instructions.js";
import { EditSchema } from "../src/core/instructions.js";

const roots: string[] = [];
async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-instructions-"));
  roots.push(root);
  await mkdir(join(root, ".uai"), { recursive: true });
  return root;
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

function instruction(overrides: Partial<Instruction> = {}): Instruction {
  return {
    id: "ins-test", status: "pending", comment: "余白「詰める」", pane: "after", screen: "index.html",
    device: "pixel8", rect: [12, 40, 300, 120],
    elements: [{ id: "home.header", target: "HomeScreen/Header", tag: "header", text: "ホーム", box: [0, 24, 412, 64], style: { display: "flex" } }],
    snapshot: null, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", ...overrides
  };
}

describe("指示ストアとYAML", () => {
  it("作成・更新・削除できる", async () => {
    const root = await project();
    const created = await createInstruction(root, {
      comment: " 余白 ", pane: "after", screen: "index.html", device: "pixel8", rect: [1, 2, 3, 4],
      elements: [{ tag: "div", box: [0, 0, 10, 10], style: {} }], snapshot: "snap"
    });
    expect(created.status).toBe("pending");
    expect(created.comment).toBe("余白");
    expect((await readInstructions(root))).toHaveLength(1);
    await updateInstruction(root, created.id, { comment: "更新" });
    expect((await readInstructions(root))[0].comment).toBe("更新");
    await deleteInstruction(root, created.id);
    expect(await readInstructions(root)).toEqual([]);
  });
  it("古い draft を pending として読み込む", async () => {
    const root = await project();
    await writeInstructions(root, [instruction({ status: "draft" as Instruction["status"] })]);
    expect((await readInstructions(root))[0].status).toBe("pending");
  });
  it("in_progress は削除できない", async () => {
    const root = await project();
    await writeInstructions(root, [instruction({ status: "in_progress" })]);
    await expect(deleteInstruction(root, "ins-test")).rejects.toThrow("AI が対応中のため削除できません");
  });
  it("状態更新と不正要素の読み飛ばしを行う", async () => {
    const root = await project();
    await writeFile(join(root, ".uai", "instructions.json"), JSON.stringify([
      { ...instruction({ status: "draft" as Instruction["status"] }), elements: [instruction().elements[0], { bad: true }] },
      { id: "bad" }
    ]));
    const items = await readInstructions(root);
    expect(items).toHaveLength(1);
    expect(items[0].elements).toHaveLength(1);
    expect(items[0].status).toBe("pending");
    expect((await setInstructionStatus(root, "ins-test", "done")).status).toBe("done");
  });
  it("YAMLをキー順と引用で出力し複数件を区切る", () => {
    const yaml = instructionToYaml(instruction());
    expect(yaml).toContain('id: "ins-test"');
    expect(yaml).toContain('instruction: "余白「詰める」"');
    expect(yaml).toContain('target: "HomeScreen/Header"');
    expect(yaml).not.toContain("style: {}");
    expect(instructionsToYaml([instruction(), instruction({ id: "ins-two" })])).toContain("\n---\n");
  });
  it("要素の不要キーを省略する", () => {
    const yaml = instructionToYaml(instruction({ elements: [{ tag: "div", box: [0, 0, 1, 1], style: {} }] }));
    expect(yaml).not.toContain("    id:");
  });
  it("edit付きの指示を空コメントでも作りYAMLへ出力する", async () => {
    const root = await project();
    const edit = { kind: "bucket" as const, scope: "token" as const, token: "--primary", property: "background-color" as const, from: "rgb(0, 0, 0)", to: "#ff0000" };
    expect(EditSchema.safeParse(edit).success).toBe(true);
    const created = await createInstruction(root, {
      comment: "", pane: "after", screen: "index.html", device: "pixel8", rect: [0, 0, 10, 10],
      elements: [], edit
    });
    expect(created.comment).toContain("トークン");
    expect(instructionToYaml(created)).toContain('edit: {"kind":"bucket"');
  });
});
