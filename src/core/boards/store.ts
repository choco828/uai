import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { letterAt } from "./letters.js";
import { findElement } from "./html-splice.js";
import { validateVariant } from "./validate.js";
import { isSafePath } from "../../server/static.js";

export interface BoardJson {
  name: string;
  target: string;
  screen: string;
  width: number;
  height: number;
  createdAt: string;
  nextIndex: number;
  /** モック(.uai/prototype)に最後に保存した案の文字 */
  appliedLetter?: string;
  variants: VariantMeta[];
}

export interface VariantMeta {
  letter: string;
  model: string;
  effort: string;
  createdAt: string;
  /** ファイルを置き換えた日時(カードの読み込み直しに使う) */
  updatedAt?: string;
  adopted: boolean;
}

export interface VariantCreate { model: string; effort: string }

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const LETTER = /^[A-Z]+$/;
const LOCK_RETRY_MS = 50;
const LOCK_TIMEOUT_MS = 10_000;
/** これより古いロックは、落ちたプロセスの取り残しとみなして消す */
const LOCK_STALE_MS = 30_000;

function validateLetter(letter: string): void {
  if (!LETTER.test(letter)) throw new Error(`案の文字が正しくありません: ${letter}`);
}

/**
 * 同じお題の board.json を、複数の AI が同時に書き換えても壊れないようにする。
 * board.lock を排他で作れた者だけが読み書きする。
 */
async function withBoardLock<T>(root: string, name: string, task: () => Promise<T>): Promise<T> {
  const lock = join(boardDir(root, name), "board.lock");
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (;;) {
    try {
      const handle = await open(lock, "wx");
      await handle.close();
      break;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
      const age = await stat(lock).then((info) => Date.now() - info.mtimeMs).catch(() => 0);
      if (age > LOCK_STALE_MS) { await rm(lock, { force: true }); continue; }
      if (Date.now() > deadline) throw new Error(`お題 ${name} がほかの処理で使用中です。少し待ってからやり直してください`);
      await new Promise((resolveWait) => setTimeout(resolveWait, LOCK_RETRY_MS));
    }
  }
  try { return await task(); }
  finally { await rm(lock, { force: true }); }
}

export function validateBoardName(name: string): void {
  if (!NAME.test(name)) throw new Error("お題の名前は半角英小文字・数字・ハイフンで、40 文字までにしてください");
}

export function validateModelEffort(model: string, effort: string): void {
  for (const [name, value] of [["model", model], ["effort", effort]] as const) {
    if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > 60) throw new Error(`${name} は前後の空白を除いて 1〜60 文字にしてください`);
  }
}

function boardsRoot(root: string): string { return join(root, ".uai", "boards"); }
function boardDir(root: string, name: string): string { validateBoardName(name); return join(boardsRoot(root), name); }

export async function createBoard(root: string, input: { name: string; target: string; screen: string; width: number; height: number }): Promise<BoardJson> {
  validateBoardName(input.name);
  if (!isSafePath(join(root, ".uai", "prototype"), input.screen)) throw new Error("screen は prototype の中の HTML パスにしてください");
  const dir = boardDir(root, input.name);
  if (await exists(dir)) throw new Error(`同じ名前のお題があります: ${input.name}`);
  const prototype = join(root, ".uai", "prototype");
  const screenPath = resolve(prototype, input.screen);
  if (!screenPath.toLowerCase().endsWith(".html")) throw new Error("screen は prototype の中の HTML パスにしてください");
  let html: string;
  try { html = await readFile(screenPath, "utf8"); } catch { throw new Error("prototype の画面ファイルが見つかりません"); }
  const found = findElement(html, input.target);
  if (!found) throw new Error(`対象の要素が見つかりません: ${input.target}`);
  await mkdir(join(dir, "original"), { recursive: true });
  await Promise.all([
    writeFile(join(dir, "original", "part.html"), found.outer, "utf8"),
    writeFile(join(dir, "original", "part.css"), "", "utf8")
  ]);
  const board: BoardJson = {
    name: input.name, target: input.target, screen: input.screen,
    width: input.width, height: input.height, createdAt: new Date().toISOString(), nextIndex: 0, variants: []
  };
  await atomicWrite(join(dir, "board.json"), JSON.stringify(board, null, 2) + "\n");
  return board;
}

export async function listBoards(root: string): Promise<BoardJson[]> {
  const base = boardsRoot(root);
  await mkdir(base, { recursive: true });
  const entries = await readdir(base, { withFileTypes: true });
  const boards: BoardJson[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !NAME.test(entry.name)) continue;
    try { boards.push(await readBoard(root, entry.name)); } catch { continue; }
  }
  return boards.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function readBoard(root: string, name: string): Promise<BoardJson> {
  const text = await readFile(join(boardDir(root, name), "board.json"), "utf8");
  try { return JSON.parse(text) as BoardJson; } catch { throw new Error(`お題の board.json を読み込めませんでした: ${name}`); }
}

export async function deleteBoard(root: string, name: string): Promise<void> {
  await rm(boardDir(root, name), { recursive: true, force: true });
}

export async function addVariant(root: string, name: string, folder: string, input: VariantCreate): Promise<string> {
  validateModelEffort(input.model, input.effort);
  const files = await readVariantFolder(folder);
  validateVariant((await readBoard(root, name)).target, files);
  return withBoardLock(root, name, async () => {
  const board = await readBoard(root, name);
  const letter = letterAt(board.nextIndex);
  const target = join(boardDir(root, name), "variants", letter);
  await mkdir(target, { recursive: true });
  await copyVariantFiles(files, target);
  const meta: VariantMeta = { letter, model: input.model.trim(), effort: input.effort.trim(), createdAt: new Date().toISOString(), adopted: false };
  await writeBoard(root, board, { ...board, nextIndex: board.nextIndex + 1, variants: [...board.variants, meta] });
  return letter;
  });
}

export async function updateVariant(root: string, name: string, letter: string, folder: string | null, input: { model?: string; effort?: string; adopted?: boolean }): Promise<void> {
  validateLetter(letter);
  await withBoardLock(root, name, async () => {
  const board = await readBoard(root, name);
  const meta = board.variants.find((item) => item.letter === letter);
  if (!meta) throw new Error(`案が見つかりません: ${letter}`);
  if (input.model !== undefined) validateModelEffort(input.model, input.effort ?? meta.effort);
  if (input.effort !== undefined) validateModelEffort(input.model ?? meta.model, input.effort);
  if (folder) {
    const files = await readVariantFolder(folder);
    validateVariant(board.target, files);
    await copyVariantFiles(files, join(boardDir(root, name), "variants", letter));
  }
  const nextMeta: VariantMeta = {
    ...meta,
    model: input.model === undefined ? meta.model : input.model.trim(),
    effort: input.effort === undefined ? meta.effort : input.effort.trim(),
    adopted: input.adopted === undefined ? meta.adopted : input.adopted,
    ...(folder ? { updatedAt: new Date().toISOString() } : {})
  };
  await writeBoard(root, board, { ...board, variants: board.variants.map((item) => item.letter === letter ? nextMeta : item) });
  });
}

export async function deleteVariant(root: string, name: string, letter: string): Promise<void> {
  validateLetter(letter);
  await withBoardLock(root, name, async () => {
  const board = await readBoard(root, name);
  if (!board.variants.some((item) => item.letter === letter)) throw new Error(`案が見つかりません: ${letter}`);
  await rm(join(boardDir(root, name), "variants", letter), { recursive: true, force: true });
  const next: BoardJson = { ...board, variants: board.variants.filter((item) => item.letter !== letter) };
  if (next.appliedLetter === letter) delete next.appliedLetter;
  await writeBoard(root, board, next);
  });
}

export async function setAppliedLetter(root: string, name: string, letter: string | null): Promise<void> {
  if (letter !== null) validateLetter(letter);
  await withBoardLock(root, name, async () => {
    const board = await readBoard(root, name);
    const next: BoardJson = { ...board };
    if (letter === null) delete next.appliedLetter;
    else next.appliedLetter = letter;
    await writeBoard(root, board, next);
  });
}

export async function readPart(root: string, name: string, letter: string): Promise<{ html: string; css: string; js: string }> {
  if (letter !== "original" && !LETTER.test(letter)) throw new Error(`案の文字が正しくありません: ${letter}`);
  const dir = letter === "original" ? join(boardDir(root, name), "original") : join(boardDir(root, name), "variants", letter);
  const readOptional = async (file: string): Promise<string> => {
    try { return await readFile(join(dir, file), "utf8"); } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw cause;
    }
  };
  return { html: await readOptional("part.html"), css: await readOptional("part.css"), js: await readOptional("part.js") };
}

async function readVariantFolder(folder: string): Promise<{ html: string; css: string; js?: string }> {
  const html = await readFile(join(folder, "part.html"), "utf8");
  const css = await readOptionalFile(join(folder, "part.css"));
  const jsText = await readOptionalFile(join(folder, "part.js"));
  return { html, css, ...(jsText ? { js: jsText } : {}) };
}

async function readOptionalFile(path: string): Promise<string> {
  try { return await readFile(path, "utf8"); } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw cause;
  }
}

async function copyVariantFiles(files: { html: string; css: string; js?: string }, target: string): Promise<void> {
  await writeFile(join(target, "part.html"), files.html, "utf8");
  await writeFile(join(target, "part.css"), files.css, "utf8");
  if (files.js) await writeFile(join(target, "part.js"), files.js, "utf8");
  else await rm(join(target, "part.js"), { force: true });
}

async function writeBoard(root: string, old: BoardJson, next: BoardJson): Promise<void> {
  void old;
  await atomicWrite(join(boardDir(root, next.name), "board.json"), JSON.stringify(next, null, 2) + "\n");
}

async function atomicWrite(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temp, text, "utf8");
  await rename(temp, path);
}

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; } catch { return false; }
}
