import http, { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { getPaths } from "../core/paths.js";
import { ensureBefore } from "../core/sides.js";
import { ensureInitialCheckpoint, resolveBeforeDir } from "../core/checkpoints.js";
import { writeRuntime, clearRuntime, RuntimeInfo } from "../core/runtime-file.js";
import { isSafePath, serveStaticFile } from "./static.js";
import { injectRuntime } from "./inject.js";
import { handleApi } from "./api.js";
import { watchDirectory, type DirectoryWatcher } from "./watch.js";
import { isAllowedHost, isAllowedOrigin, isRequestAllowed } from "./guard.js";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { hostPage } from "../core/boards/host-page.js";

export interface RunningServer {
  port: number;
  httpServer: http.Server;
  close: () => Promise<void>;
}

export async function startServer(root: string): Promise<RunningServer> {
  const paths = getPaths(root);
  await ensureBefore(root);
  await ensureInitialCheckpoint(root);
  const clients = new Set<WebSocket>();
  const sendAll = (message: object): void => {
    const text = JSON.stringify(message);
    for (const client of clients) if (client.readyState === WebSocket.OPEN) client.send(text);
  };
  const watchers: Partial<Record<"before" | "after", DirectoryWatcher>> = {};
  /**
   * API からの通知。ペインの再読み込みは、先に監視へ今の内容を通知済みとして伝えてから送る
   * (監視が同じ変更をあとからもう一度通知して、二重に再読み込みしないように)。
   */
  const broadcast = (message: object): void => {
    const pane = (message as { type?: string; pane?: string }).type === "reload" ? (message as { pane?: string }).pane : undefined;
    const watcher = pane === "before" || pane === "after" ? watchers[pane] : undefined;
    if (!watcher) {
      sendAll(message);
      return;
    }
    void watcher.markNotified().finally(() => sendAll(message));
  };
  const entryDirectory = dirname(fileURLToPath(import.meta.url));
  const distRoot = import.meta.url.endsWith(".ts") ? resolve(entryDirectory, "../../dist") : resolve(entryDirectory, "..");
  const appRoot = resolve(distRoot, "app");
  const browserRoot = resolve(distRoot, "browser");
  const sharedRoot = resolve(distRoot, "shared");

  let port = 0;
  const httpServer = http.createServer(async (request, response) => {
    try {
      if (!isRequestAllowed(request.method, request.headers.host, request.headers.origin, port)) {
        response.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
        response.end("このオリジンからのアクセスは許可されていません");
        return;
      }
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (await handleApi(request, response, root, url, broadcast)) return;
      await routeStatic(request, response, url, root, appRoot, browserRoot, sharedRoot, paths);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "サーバー処理中にエラーが発生しました";
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end(message);
    }
  });
  const wsServer = new WebSocketServer({
    server: httpServer,
    path: "/ws",
    verifyClient: ({ req }: { req: IncomingMessage }) => isAllowedHost(req.headers.host, port) && isAllowedOrigin(req.headers.origin, port)
  });
  wsServer.on("connection", (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
  });

  await new Promise<void>((resolveListening, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", resolveListening);
  });
  const address = httpServer.address();
  /* v8 ignore next */
  if (!address || typeof address === "string") throw new Error("サーバーのポートを取得できませんでした");
  port = address.port;
  const runtime: RuntimeInfo = { port: address.port, pid: process.pid, startedAt: new Date().toISOString() };
  await writeRuntime(root, runtime);

  const prototypeWatcher = watchDirectory(paths.prototype, () => {
    sendAll({ type: "reload", pane: "after" });
  });
  const beforeWatcher = watchDirectory(paths.before, () => {
    sendAll({ type: "reload", pane: "before" });
  });
  await mkdir(join(root, ".uai", "boards"), { recursive: true });
  const boardsWatcher = watchDirectory(join(root, ".uai", "boards"), () => {
    sendAll({ type: "boards" });
  });
  watchers.after = prototypeWatcher;
  watchers.before = beforeWatcher;
  const close = async (): Promise<void> => {
    boardsWatcher.close();
    prototypeWatcher.close();
    beforeWatcher.close();
    for (const client of clients) client.close();
    await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
    await clearRuntime(root);
  };
  const shutdown = async (): Promise<void> => {
    await close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return { port: address.port, httpServer, close };
}

async function routeStatic(request: IncomingMessage, response: ServerResponse, url: URL, root: string, appRoot: string, browserRoot: string, sharedRoot: string, paths: ReturnType<typeof getPaths>): Promise<void> {
  /* v8 ignore next */
  if (request.method !== "GET") {
    response.writeHead(404);
    response.end("見つかりません");
    return;
  }
  if (url.pathname === "/") {
    await serveStaticFile(response, appRoot, "index.html");
    return;
  }
  if (url.pathname.startsWith("/app/")) {
    if (!await serveStaticFile(response, appRoot, url.pathname.slice("/app/".length))) notFound(response);
    return;
  }
  if (url.pathname.startsWith("/browser/")) {
    if (!await serveStaticFile(response, browserRoot, url.pathname.slice("/browser/".length))) notFound(response);
    return;
  }
  if (url.pathname.startsWith("/shared/")) {
    if (!await serveStaticFile(response, sharedRoot, url.pathname.slice("/shared/".length))) notFound(response);
    return;
  }
  const cardMatch = url.pathname.match(/^\/card\/([a-z0-9][a-z0-9-]{0,39})\/([A-Z]+|original)\/$/);
  if (cardMatch && request.method === "GET") {
    try {
      const html = await hostPage(root, cardMatch[1], cardMatch[2]);
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(html);
    } catch (cause) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end(cause instanceof Error ? cause.message : "カードが見つかりません");
    }
    return;
  }
  const cardFileMatch = url.pathname.match(/^\/card-files\/([a-z0-9][a-z0-9-]{0,39})\/([A-Z]+|original)\/([^/]+)$/);
  if (cardFileMatch && request.method === "GET") {
    const [, name, letter, file] = cardFileMatch;
    const base = join(root, ".uai", "boards", name, letter === "original" ? "original" : `variants/${letter}`);
    if (!isSafePath(base, file)) {
      response.writeHead(403);
      response.end("禁止されたパスです");
      return;
    }
    await serveStaticFile(response, base, file);
    return;
  }
  const rawPath = request.url?.split("?")[0] || "";
  if (rawPath.startsWith("/reports/")) {
    const relative = rawPath.slice("/reports/".length);
    const reportsRoot = resolve(paths.uai, "reports");
    if (!isSafePath(reportsRoot, relative)) {
      response.writeHead(403);
      response.end("禁止されたパスです");
      return;
    }
    const served = await serveStaticFile(response, reportsRoot, relative);
    if (!served) { response.writeHead(404); response.end("ファイルが見つかりません"); }
    return;
  }
  if (url.pathname.startsWith("/pane/after/")) await servePane(response, paths.prototype, "after", url.pathname.slice("/pane/after/".length));
  else if (url.pathname.startsWith("/pane/before/")) {
    await ensureBefore(root);
    await servePane(response, await resolveBeforeDir(root), "before", url.pathname.slice("/pane/before/".length));
  } else {
    response.writeHead(404);
    response.end("見つかりません");
  }
}

function notFound(response: ServerResponse): void {
  response.writeHead(404);
  response.end("ファイルが見つかりません");
}

async function servePane(response: ServerResponse, paneRoot: string, pane: "before" | "after", relative: string): Promise<void> {
  const path = relative || "index.html";
  if (!isSafePath(paneRoot, path)) {
    response.writeHead(403);
    response.end("禁止されたパスです");
    return;
  }
  if (/\.(html|htm)$/i.test(path)) {
    try {
      const html = await readFile(resolve(paneRoot, path), "utf8");
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(injectRuntime(html, pane));
      return;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
        response.writeHead(404);
        response.end("ページが見つかりません");
        return;
      }
      throw cause;
    }
  }
  const served = await serveStaticFile(response, paneRoot, path);
  if (!served) {
    response.writeHead(404);
    response.end("ファイルが見つかりません");
  }
}
