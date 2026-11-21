import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { getPaths } from "./paths.js";
import type { ElementInfo } from "../shared/describe.js";
import { error } from "./log.js";

export const InstructionStatus = z.enum(["draft", "pending", "in_progress", "done", "adopted", "rejected"]);
export type InstructionStatus = z.infer<typeof InstructionStatus>;

export const ElementSchema = z.object({
  id: z.string().optional(),
  target: z.string().optional(),
  tag: z.string(),
  text: z.string().optional(),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  style: z.record(z.string(), z.string())
});

export const InstructionSchema = z.object({
  id: z.string(),
  status: InstructionStatus,
  comment: z.string(),
  pane: z.enum(["before", "after"]),
  screen: z.string(),
  device: z.string(),
  rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  elements: z.array(z.unknown()),
  snapshot: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export interface Instruction {
  id: string;
  status: InstructionStatus;
  comment: string;
  pane: "before" | "after";
  screen: string;
  device: string;
  rect: [number, number, number, number];
  elements: ElementInfo[];
  snapshot: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InstructionInput {
  comment: string;
  pane: "before" | "after";
  screen: string;
  device: string;
  rect: [number, number, number, number];
  elements: ElementInfo[];
  snapshot?: string | null;
}

export async function readInstructions(root: string): Promise<Instruction[]> {
  try {
    const value: unknown = JSON.parse(await readFile(getPaths(root).instructions, "utf8"));
    if (!Array.isArray(value)) return [];
    const result: Instruction[] = [];
    for (const item of value) {
      if (typeof item !== "object" || item === null) continue;
      const legacy = item as { id?: unknown; text?: unknown; status?: unknown; createdAt?: unknown };
      const candidate = "comment" in item ? item : {
        id: legacy.id,
        status: legacy.status,
        comment: legacy.text,
        pane: "after",
        screen: "index.html",
        device: "",
        rect: [0, 0, 0, 0],
        elements: [],
        snapshot: null,
        createdAt: legacy.createdAt,
        updatedAt: legacy.createdAt
      };
      const parsed = InstructionSchema.safeParse(candidate);
      if (!parsed.success) {
        error(`不正な指示を読み飛ばしました: ${String(legacy.id || "IDなし")}`);
        continue;
      }
      const validElements: ElementInfo[] = [];
      for (const element of parsed.data.elements) {
        const elementParsed = ElementSchema.safeParse(element);
        if (elementParsed.success) validElements.push(elementParsed.data);
        else error("不正な指示要素を読み飛ばしました");
      }
      result.push({ ...parsed.data, elements: validElements });
    }
    return result;
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`指示ファイルを読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

export async function writeInstructions(root: string, instructions: Instruction[]): Promise<void> {
  await writeFile(getPaths(root).instructions, `${JSON.stringify(instructions, null, 2)}\n`, "utf8");
}

export async function createInstruction(root: string, input: InstructionInput): Promise<Instruction> {
  const now = new Date().toISOString();
  const random = Math.floor(Math.random() * 65536).toString(36).padStart(4, "0").slice(-4);
  const instruction: Instruction = {
    id: `ins-${Date.now().toString(36)}-${random}`,
    status: "draft",
    comment: input.comment.trim(),
    pane: input.pane,
    screen: input.screen,
    device: input.device,
    rect: input.rect,
    elements: input.elements,
    snapshot: input.snapshot ?? null,
    createdAt: now,
    updatedAt: now
  };
  if (!InstructionSchema.safeParse(instruction).success) throw new Error("指示の入力内容が正しくありません");
  await writeInstructions(root, [...await readInstructions(root), instruction]);
  return instruction;
}

export async function updateInstruction(root: string, id: string, patch: { status?: InstructionStatus; comment?: string }): Promise<Instruction> {
  const items = await readInstructions(root);
  const found = items.find((item) => item.id === id);
  if (!found) throw new Error(`指示が見つかりません: ${id}`);
  const updated: Instruction = {
    ...found,
    status: patch.status ?? found.status,
    comment: patch.comment === undefined ? found.comment : patch.comment,
    updatedAt: new Date().toISOString()
  };
  await writeInstructions(root, items.map((item) => item.id === id ? updated : item));
  return updated;
}

export async function deleteInstruction(root: string, id: string): Promise<void> {
  const items = await readInstructions(root);
  const found = items.find((item) => item.id === id);
  if (!found) throw new Error(`指示が見つかりません: ${id}`);
  if (found.status !== "draft") throw new Error("送信済みの指示は削除できません");
  await writeInstructions(root, items.filter((item) => item.id !== id));
}

export async function sendDrafts(root: string): Promise<Instruction[]> {
  const items = await readInstructions(root);
  const sent = items.filter((item) => item.status === "draft").map((item) => ({
    ...item,
    status: "pending" as const,
    updatedAt: new Date().toISOString()
  }));
  await writeInstructions(root, items.map((item) => sent.find((changed) => changed.id === item.id) || item));
  return sent;
}

export async function setInstructionStatus(root: string, id: string, status: InstructionStatus): Promise<Instruction> {
  return updateInstruction(root, id, { status });
}
