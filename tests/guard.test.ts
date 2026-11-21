import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { WebSocket } from "ws";
import { isAllowedHost, isAllowedOrigin, isRequestAllowed } from "../src/server/guard.js";
import { initProject } from "../src/commands/init.js";
import { startServer, type RunningServer } from "../src/server/server.js";

describe("guard(純粋関数)", () => {
  it("Host は 127.0.0.1 / localhost と自分のポートだけを許可する", () => {
    expect(isAllowedHost("127.0.0.1:5000", 5000)).toBe(true);
    expect(isAllowedHost("localhost:5000", 5000)).toBe(true);
    expect(isAllowedHost("evil.example:5000", 5000)).toBe(false);
    expect(isAllowedHost("127.0.0.1:5001", 5000)).toBe(false);
    expect(isAllowedHost("127.0.0.1", 5000)).toBe(false);
    expect(isAllowedHost(undefined, 5000)).toBe(false);
  });
  it("Origin は無しか自分のオリジンだけを許可する", () => {
    expect(isAllowedOrigin(undefined, 5000)).toBe(true);
    expect(isAllowedOrigin("http://127.0.0.1:5000", 5000)).toBe(true);
    expect(isAllowedOrigin("http://localhost:5000", 5000)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", 5000)).toBe(false);
    expect(isAllowedOrigin("http://127.0.0.1:5001", 5000)).toBe(false);
    expect(isAllowedOrigin("null", 5000)).toBe(false);
  });
  it("GET は Origin を問わず、POST は他のオリジンを拒否する", () => {
    expect(isRequestAllowed("GET", "127.0.0.1:5000", "https://evil.example", 5000)).toBe(true);
    expect(isRequestAllowed("POST", "127.0.0.1:5000", "https://evil.example", 5000)).toBe(false);
    expect(isRequestAllowed("POST", "127.0.0.1:5000", undefined, 5000)).toBe(true);
    expect(isRequestAllowed("GET", "evil.example:5000", undefined, 5000)).toBe(false);
  });
});

describe("guard(サーバー)", () => {
  let server: RunningServer | null = null;
  let root = "";
  afterEach(async () => {
    await server?.close();
    server = null;
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function start(): Promise<RunningServer> {
    root = await mkdtemp(join(tmpdir(), "uai-guard-"));
    await initProject({ cwd: root, agent: "generic" });
    server = await startServer(root);
    return server;
  }

  function raw(port: number, method: string, path: string, headers: Record<string, string>): Promise<number> {
    return new Promise((resolveStatus, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
        res.resume();
        resolveStatus(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("他のオリジンからの POST と、偽の Host を 403 にする", async () => {
    const { port } = await start();
    expect(await raw(port, "POST", "/api/snapshot", { origin: "https://evil.example" })).toBe(403);
    expect(await raw(port, "GET", "/api/health", { host: `evil.example:${port}` })).toBe(403);
    expect(await raw(port, "POST", "/api/snapshot", { origin: `http://127.0.0.1:${port}` })).toBe(200);
  });

  it("他のオリジンからの WebSocket 接続を拒否する", async () => {
    const { port } = await start();
    const result = await new Promise<string>((resolveResult) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: "https://evil.example" });
      socket.on("open", () => { socket.close(); resolveResult("open"); });
      socket.on("error", () => resolveResult("rejected"));
    });
    expect(result).toBe("rejected");
  });
});
