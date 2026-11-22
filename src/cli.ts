#!/usr/bin/env node
import { initProject } from "./commands/init.js";
import { openProject } from "./commands/open.js";
import { serveCommand } from "./commands/serve.js";
import { runMcp } from "./commands/mcp.js";
import { copyToBeforeCommand, copyToAfterCommand } from "./commands/copy.js";
import { info, error } from "./core/log.js";
import { verifyCommand } from "./core/porting/cli.js";
import { mcpGetDebugValues } from "./mcp/tools.js";
import { findProjectRoot } from "./core/paths.js";
import { addVariant, deleteVariant, listBoards, readBoard, updateVariant } from "./core/boards/store.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readInstructions } from "./core/instructions.js";

const args = process.argv.slice(2);
const command = args[0];

async function main(): Promise<void> {
  if (!command || command === "--help" || command === "-h") {
    info("使い方:");
    info("  uai init [--target unity-ugui|unity-uitk|compose|web] [--agent claude|codex|generic]");
    info("  uai open [--no-browser]");
    info("  uai serve");
    info("  uai mcp");
    info("  uai copy-to-before");
    info("  uai copy-to-after");
    info("  uai snapshot (copy-to-before の別名)");
    info("  uai verify");
    info("  uai debug-values");
    info("  uai board list");
    info("  uai board show <お題>");
    info("  uai variant add <お題> <フォルダ> --model <名前> --effort <値>");
    info("  uai variant update <お題> <文字> [<フォルダ>] [--model <名前>] [--effort <値>]");
    return;
  }
  if (command === "init") {
    const target = optionValue(args, "--target") as "unity-ugui" | "unity-uitk" | "compose" | "web" | undefined;
    const agent = optionValue(args, "--agent") as "claude" | "codex" | "generic" | undefined;
    await initProject({ target, agent });
    return;
  }
  if (command === "open") {
    await openProject(process.cwd(), args.includes("--no-browser"));
    return;
  }
  if (command === "serve") {
    process.exitCode = await serveCommand();
    return;
  }
  if (command === "copy-to-before" || command === "snapshot") {
    await copyToBeforeCommand();
    return;
  }
  if (command === "copy-to-after") {
    await copyToAfterCommand();
    return;
  }
  if (command === "board") {
    await boardCommand(args);
    return;
  }
  if (command === "variant") {
    await variantCommand(args);
    return;
  }
  if (command === "verify") {
    process.exitCode = await verifyCommand(process.cwd(), info);
    return;
  }
  if (command === "debug-values") {
    const values = await mcpGetDebugValues(process.cwd());
    process.stdout.write(JSON.stringify(values, null, 2) + "\n");
    return;
  }
  if (command === "mcp") {
    await runMcp();
    return;
  }
  error(`不明なコマンドです: ${command}`);
  process.exitCode = 1;
}

async function boardCommand(args: string[]): Promise<void> {
  const root = findProjectRoot(process.cwd());
  if (!root) throw new Error("uai init を先に実行してください");
  if (args[1] === "list") {
    process.stdout.write(JSON.stringify(await listBoards(root), null, 2) + "\n");
    return;
  }
  if (args[1] === "show" && args[2]) {
    const board = await readBoard(root, args[2]);
    const prototype = join(root, ".uai", "prototype");
    let screen = "";
    try { screen = await readFile(join(prototype, board.screen), "utf8"); } catch { throw new Error("お題の画面ファイルが見つかりません"); }
    const stylesheets = Array.from(screen.matchAll(/<link\b[^>]*rel\s*=\s*(["'])stylesheet\1[^>]*\bhref\s*=\s*(["'])([^"']+)\2/gi)).map((match) => match[3]);
    let tokensCss = "";
    try { tokensCss = await readFile(join(prototype, "tokens.css"), "utf8"); } catch { tokensCss = ""; }
    const tokens = Array.from(tokensCss.matchAll(/--([A-Za-z0-9_-]+)\s*:\s*([^;]+);/g)).map((match) => ({ name: `--${match[1]}`, value: match[2].trim() }));
    const original = await readFile(join(root, ".uai", "boards", board.name, "original", "part.html"), "utf8");
    const instructions = await readInstructions(root);
    const cardInstructions = (letter: string) => instructions
      .filter((item) => item.screen === `card:${board.name}:${letter}` && ["draft", "pending", "in_progress"].includes(item.status))
      .map(({ id, status, comment, edit }) => ({ id, status, comment, edit }));
    process.stdout.write(JSON.stringify({
      name: board.name, target: board.target, screen: board.screen, width: board.width, height: board.height,
      original: { html: original, instructions: cardInstructions("original") }, stylesheets, tokens,
      variants: board.variants.map(({ letter, model, effort, adopted }) => ({
        letter, model, effort, adopted, instructions: cardInstructions(letter)
      })),
      rules: "part.html はルート要素が 1 つだけで、先頭以外の要素や html/head/body を含めず、ルートに対象の data-uai-id を付けてください。CSS はルート要素の data-uai-id セレクタから始め、@import は不可です。新しい色はルート要素の上で CSS 変数として定義し、tokens.css に触らないでください。カードに指示があれば、それを反映して uai variant update で案を直し、指示の状態を done にする(uai_set_instruction_status)。置き方: uai variant add <お題> <フォルダ> --model <モデル名> --effort <エフォート>"
    }, null, 2) + "\n");
    return;
  }
  throw new Error("board の使い方が正しくありません");
}

async function variantCommand(args: string[]): Promise<void> {
  const root = findProjectRoot(process.cwd());
  if (!root) throw new Error("uai init を先に実行してください");
  if (args[1] === "add") {
    const board = args[2];
    const folder = args[3];
    const model = optionValue(args, "--model");
    const effort = optionValue(args, "--effort");
    if (!board || !folder) throw new Error("お題とフォルダを指定してください");
    if (!model || !effort) throw new Error("--model と --effort を指定してください(自分のモデル名とエフォート)");
    const letter = await addVariant(root, board, folder, { model, effort });
    process.stdout.write(`案 ${letter} を置きました\n`);
    return;
  }
  if (args[1] === "update") {
    const board = args[2];
    const letter = args[3];
    const model = optionValue(args, "--model");
    const effort = optionValue(args, "--effort");
    if (!model && !effort) throw new Error("--model と --effort を指定してください(自分のモデル名とエフォート)");
    if (!board || !letter) throw new Error("お題と案の文字を指定してください");
    const folderIndex = args.findIndex((value, index) => index >= 4 && value !== "--model" && value !== "--effort" && value !== model && value !== effort);
    const folder = folderIndex >= 0 ? args[folderIndex] : null;
    await updateVariant(root, board, letter, folder, { model, effort });
    process.stdout.write(`案 ${letter} を更新しました\n`);
    return;
  }
  throw new Error("variant の使い方が正しくありません");
}

function optionValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

main().catch((cause) => {
  error(cause instanceof Error ? cause.message : "予期しないエラーが発生しました");
  process.exitCode = 1;
});
