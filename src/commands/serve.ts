import { findProjectRoot } from "../core/paths.js";
import { error, info } from "../core/log.js";
import { startServer } from "../server/server.js";

export async function serveCommand(cwd: string = process.cwd()): Promise<number> {
  const root = findProjectRoot(cwd);
  if (!root) {
    error("uai init を先に実行してください");
    return 1;
  }
  try {
    const server = await startServer(root);
    info(`UAI を起動しました: http://127.0.0.1:${server.port}/`);
    return 0;
  } catch (cause) {
    error(`サーバーを起動できませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
    return 1;
  }
}
