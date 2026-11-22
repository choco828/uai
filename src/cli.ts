#!/usr/bin/env node
import { initProject } from "./commands/init.js";
import { openProject } from "./commands/open.js";
import { serveCommand } from "./commands/serve.js";
import { runMcp } from "./commands/mcp.js";
import { copyToBeforeCommand, copyToAfterCommand } from "./commands/copy.js";
import { info, error } from "./core/log.js";
import { verifyCommand } from "./core/porting/cli.js";
import { mcpGetDebugValues } from "./mcp/tools.js";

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

function optionValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

main().catch((cause) => {
  error(cause instanceof Error ? cause.message : "予期しないエラーが発生しました");
  process.exitCode = 1;
});
