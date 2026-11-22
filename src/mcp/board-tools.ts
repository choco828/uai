import { findProjectRoot } from "../core/paths.js";
import { addVariant, listBoards, readBoard, updateVariant } from "../core/boards/store.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function mcpBoardList(cwd: string): Promise<unknown> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  return listBoards(root);
}

export async function mcpBoardShow(cwd: string, boardName: string): Promise<unknown> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const board = await readBoard(root, boardName);
  const prototype = join(root, ".uai", "prototype");
  let screen = "";
  try { screen = await readFile(join(prototype, board.screen), "utf8"); } catch { throw new Error("お題の画面ファイルが見つかりません"); }
  const stylesheets = Array.from(screen.matchAll(/<link\b[^>]*rel\s*=\s*(["'])stylesheet\1[^>]*\bhref\s*=\s*(["'])([^"']+)\2/gi)).map((match) => match[3]);
  let tokensCss = "";
  try { tokensCss = await readFile(join(prototype, "tokens.css"), "utf8"); } catch { tokensCss = ""; }
  const tokens = Array.from(tokensCss.matchAll(/--([A-Za-z0-9_-]+)\s*:\s*([^;]+);/g)).map((match) => ({ name: `--${match[1]}`, value: match[2].trim() }));
  const original = await readFile(join(root, ".uai", "boards", board.name, "original", "part.html"), "utf8");
  return {
    name: board.name, target: board.target, screen: board.screen, width: board.width, height: board.height,
    original: { html: original }, stylesheets, tokens,
    variants: board.variants.map(({ letter, model, effort, adopted }) => ({ letter, model, effort, adopted })),
    rules: "part.html はルート要素が 1 つだけで、ルートに対象の data-uai-id を付けてください。CSS はルート要素の data-uai-id セレクタから始め、@import は不可です。新しい色はルート要素の上で CSS 変数として定義し、tokens.css には触らないでください。置き方: uai variant add <お題> <フォルダ> --model <モデル名> --effort <エフォート>"
  };
}

export async function mcpVariantAdd(cwd: string, board: string, folder: string, model: string, effort: string): Promise<{ letter: string }> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  const letter = await addVariant(root, board, folder, { model, effort });
  return { letter };
}

export async function mcpVariantUpdate(cwd: string, board: string, letter: string, folder?: string, model?: string, effort?: string): Promise<{ ok: true }> {
  const root = findProjectRoot(cwd);
  if (!root) throw new Error("uai init を先に実行してください");
  await updateVariant(root, board, letter, folder ?? null, { model, effort });
  return { ok: true };
}
