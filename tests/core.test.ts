import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtemp, rm, mkdir, readdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { findProjectRoot, getPaths } from "../src/core/paths.js";
import { loadConfig, writeConfig, DEFAULT_CONFIG } from "../src/core/config.js";
import { ensureBefore, copyAfterToBefore, copyBeforeToAfter, replaceDirectoryContents } from "../src/core/sides.js";
import { adopt, reject } from "../src/core/adopt.js";
import { readInstructions, setInstructionStatus, writeInstructions } from "../src/core/instructions.js";
import { injectRuntime } from "../src/server/inject.js";
import { clampRate, snapRate, rateToSlider, sliderToRate } from "../src/shared/speed.js";
import { parseSyncEvent, resolveTarget, serializeSyncEvent, toScrollRatio, fromScrollRatio, isScrollEcho } from "../src/shared/sync.js";
import { initProject } from "../src/commands/init.js";
import { isGitRepo } from "../src/core/git.js";
import { isUaiMessage } from "../src/shared/protocol.js";
import { readRuntime, writeRuntime, clearRuntime, isRuntimeAlive } from "../src/core/runtime-file.js";
import { readState, writeState } from "../src/core/state.js";
import { copyToBeforeCommand, copyToAfterCommand } from "../src/commands/copy.js";
import { serveCommand } from "../src/commands/serve.js";
import { isSafePath, serveStaticFile } from "../src/server/static.js";
import { openProject } from "../src/commands/open.js";
import { watchDirectory } from "../src/server/watch.js";
import { PassThrough } from "node:stream";

const exec = promisify(execFile);
const tempDirs: string[] = [];

async function tempProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "uai-test-"));
  tempDirs.push(root);
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });
  await writeFile(join(root, ".uai", "config.json"), JSON.stringify(DEFAULT_CONFIG));
  await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>元</h1>");
  return root;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("pathsとconfig", () => {
  it("上位からプロジェクトルートを見つける", async () => {
    const root = await tempProject();
    expect(findProjectRoot(join(root, ".uai", "prototype"))).toBe(root);
  });
  it("壊れた設定は日本語エラーになる", async () => {
    const root = await tempProject();
    await writeFile(join(root, ".uai", "config.json"), "{");
    await expect(loadConfig(root)).rejects.toThrow("設定ファイル");
  });
  it("不正な設定値は日本語エラーになる", async () => {
    const root = await tempProject();
    await writeConfig(root, { ...DEFAULT_CONFIG, snapshots: { max: 0 } });
    await expect(loadConfig(root)).rejects.toThrow("設定ファイル");
  });
});

describe("sides", () => {
  it("prototypeからbeforeを作る", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    expect(await readFile(join(root, ".uai", "before", "index.html"), "utf8")).toBe("<h1>元</h1>");
  });
  it("activeSnapshotのスナップショットからbeforeへ移行する", async () => {
    const root = await tempProject();
    await mkdir(join(root, ".uai", "snapshots", "20260101-010000-001"), { recursive: true });
    await writeFile(join(root, ".uai", "snapshots", "20260101-010000-001", "index.html"), "<h1>旧変更前</h1>");
    await writeState(root, { activeSnapshot: "20260101-010000-001" });
    await ensureBefore(root);
    expect(await readFile(join(root, ".uai", "before", "index.html"), "utf8")).toBe("<h1>旧変更前</h1>");
  });
  it("既存のbeforeは触らない", async () => {
    const root = await tempProject();
    await mkdir(join(root, ".uai", "before"), { recursive: true });
    await writeFile(join(root, ".uai", "before", "index.html"), "<h1>固定変更前</h1>");
    await ensureBefore(root);
    expect(await readFile(join(root, ".uai", "before", "index.html"), "utf8")).toBe("<h1>固定変更前</h1>");
  });
  it("変更後を変更前へコピーして退避を作る", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>変更後</h1>");
    const result = await copyAfterToBefore(root);
    expect(await readFile(join(root, ".uai", "before", "index.html"), "utf8")).toBe("<h1>変更後</h1>");
    expect(await readFile(join(root, ".uai", "backups", result.backup, "index.html"), "utf8")).toBe("<h1>元</h1>");
  });
  it("変更前を変更後へコピーして退避を作る", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "before", "index.html"), "<h1>戻す内容</h1>");
    const result = await copyBeforeToAfter(root);
    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toBe("<h1>戻す内容</h1>");
    expect(await readFile(join(root, ".uai", "backups", result.backup, "index.html"), "utf8")).toBe("<h1>元</h1>");
  });
  it("退避上限を超えた古いものを消す", async () => {
    const root = await tempProject();
    await writeConfig(root, { ...DEFAULT_CONFIG, snapshots: { max: 1 } });
    await copyAfterToBefore(root);
    await copyAfterToBefore(root);
    const entries = await readdir(join(root, ".uai", "backups"));
    expect(entries.length).toBe(1);
  });
  it("ディレクトリ内容だけを置換して監視ディレクトリを維持する", async () => {
    const root = await tempProject();
    const source = join(root, "source");
    const dest = join(root, "dest");
    await mkdir(source, { recursive: true });
    await mkdir(dest, { recursive: true });
    await writeFile(join(source, "new.txt"), "new");
    await writeFile(join(dest, "old.txt"), "old");
    await replaceDirectoryContents(source, dest);
    expect(await readFile(join(dest, "new.txt"), "utf8")).toBe("new");
  });
});

describe("adoptとreject", () => {
  it("before側を採用するとprototypeへ反映しadoptedを置換する", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "before", "index.html"), "<h1>before採用</h1>");
    await adopt(root, { side: "before", summary: "before" });
    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toBe("<h1>before採用</h1>");
    expect(await readFile(join(root, ".uai", "adopted", "index.html"), "utf8")).toBe("<h1>before採用</h1>");
  });
  it("前回の採用から変わっていなければ移植の作業待ちに積まない", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>一回目</h1>");
    const first = await adopt(root, { side: "after" });
    expect(first).toMatchObject({ side: "after", queued: true });
    const second = await adopt(root, { side: "after" });
    expect(second.queued).toBe(false);
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>AI の変更</h1>");
    const back = await adopt(root, { side: "before" });
    expect(back).toMatchObject({ side: "before", queued: false });
    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toBe("<h1>一回目</h1>");
    expect(JSON.parse(await readFile(join(root, ".uai", "port-queue.json"), "utf8"))).toHaveLength(1);
  });
  it("採用側の指定が不正なら例外になる", async () => {
    const root = await tempProject();
    await expect(adopt(root, { side: "left" as "after" })).rejects.toThrow("採用側");
  });
  it("gitリポジトリでなくても採用できる", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>変更後</h1>");
    const result = await adopt(root, "テスト");
    expect(result.ok).toBe(true);
    expect(JSON.parse(await readFile(join(root, ".uai", "port-queue.json"), "utf8"))).toHaveLength(1);
  });
  it("壊れた移植キューは利用者向けエラーになる", async () => {
    const root = await tempProject();
    await writeFile(join(root, ".uai", "port-queue.json"), "{");
    await expect(adopt(root)).rejects.toThrow("移植キュー");
  });
  it("gitリポジトリで採用してコミットできる", async () => {
    const root = await tempProject();
    await exec("git", ["init"], { cwd: root });
    await exec("git", ["config", "user.email", "test@example.com"], { cwd: root });
    await exec("git", ["config", "user.name", "UAI Test"], { cwd: root });
    expect(await isGitRepo(root)).toBe(true);
    const result = await adopt(root, "採用");
    expect(result.ok).toBe(true);
  });
  it("git commit が失敗してもgitErrorを返す", async () => {
    const root = await tempProject();
    await exec("git", ["init"], { cwd: root });
    await exec("git", ["config", "user.email", ""], { cwd: root });
    await exec("git", ["config", "user.name", ""], { cwd: root });
    const result = await adopt(root);
    expect(result.ok).toBe(true);
    expect(result.gitError).toBeTruthy();
  });
  it("却下すると変更前の内容に戻る", async () => {
    const root = await tempProject();
    await ensureBefore(root);
    await writeFile(join(root, ".uai", "before", "index.html"), "<h1>元</h1>");
    await writeFile(join(root, ".uai", "prototype", "index.html"), "<h1>却下対象</h1>");
    await reject(root);
    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toBe("<h1>元</h1>");
  });
});

describe("指示", () => {
  it("取得、更新、フィルタなしができる", async () => {
    const root = await tempProject();
    expect(await readInstructions(root)).toEqual([]);
    await writeInstructions(root, [{ id: "1", text: "余白", status: "pending", createdAt: "2026-01-01" }]);
    expect(await readInstructions(root)).toHaveLength(1);
    await setInstructionStatus(root, "1", "done");
    expect((await readInstructions(root))[0].status).toBe("done");
    await expect(setInstructionStatus(root, "missing", "done")).rejects.toThrow("指示が見つかりません");
    await writeFile(join(root, ".uai", "instructions.json"), "{");
    await expect(readInstructions(root)).rejects.toThrow("指示ファイル");
  });
});

describe("injectとstatic", () => {
  it("headありとなしへruntimeを差し込む", () => {
    expect(injectRuntime("<html><head></head><body></body></html>", "after")).toContain('data-uai-pane="after"');
    expect(injectRuntime("<body></body>", "before")).toMatch(/^<script/);
  });
  it("トラバーサルを拒否する", () => {
    expect(isSafePath("/tmp/uai", "../x")).toBe(false);
    expect(isSafePath("/tmp/uai", "safe.html")).toBe(true);
    expect(isSafePath("/tmp/uai", "%E0%A4%A")).toBe(false);
  });
  it("static配信は禁止パスと不正パスを処理する", async () => {
    const root = await tempProject();
    const response = { writeHead: () => undefined, end: () => undefined } as unknown as import("node:http").ServerResponse;
    expect(await serveStaticFile(response, root, "../secret.txt")).toBe(true);
    expect(await serveStaticFile(response, root, "%E0%A4%A")).toBe(true);
    await writeFile(join(root, "safe.txt"), "ok");
    const stream = new PassThrough();
    (stream as unknown as { writeHead: () => void }).writeHead = () => undefined;
    expect(await serveStaticFile(stream as unknown as import("node:http").ServerResponse, root, "safe.txt")).toBe(true);
    expect(await serveStaticFile(stream as unknown as import("node:http").ServerResponse, root, "missing.txt")).toBe(false);
  });
});

describe("速度と同期", () => {
  it("倍率を範囲とスナップ値に収める", () => {
    expect(clampRate(100)).toBe(4);
    expect(clampRate(Number.NaN)).toBe(1);
    expect(clampRate(0)).toBe(0.05);
    expect(snapRate(0.24)).toBe(0.25);
    expect(snapRate(1.04)).toBe(1);
    expect(sliderToRate(-100)).toBe(0.05);
    expect(sliderToRate(2000)).toBeCloseTo(4, 10);
  });
  it("対数スライダーを往復する", () => {
    expect(sliderToRate(rateToSlider(2))).toBe(2);
  });
  it("同期イベントを検証・直列化する", () => {
    const event = { kind: "click" as const, id: "button", timestamp: 1 };
    expect(parseSyncEvent(serializeSyncEvent(event))).toEqual(event);
    expect(parseSyncEvent("{")).toBeNull();
    expect(parseSyncEvent(JSON.stringify({ kind: "other", timestamp: 1 }))).toBeNull();
    expect(parseSyncEvent(JSON.stringify({ kind: "click", timestamp: 1 }))).toBeNull();
    expect(parseSyncEvent(JSON.stringify({ kind: "click", id: "x", timestamp: "bad" }))).toBeNull();
    expect(resolveTarget("button", undefined)).toBe("id");
    expect(resolveTarget(undefined, { rx: 0.5, ry: 0.5 })).toBe("coordinate");
    expect(isUaiMessage({ source: "uai", type: "ready" })).toBe(true);
    expect(isUaiMessage({ source: "other" })).toBe(false);
    expect(isUaiMessage(null)).toBe(false);
    expect(isUaiMessage("text")).toBe(false);
    expect(toScrollRatio(50, 500, 100)).toBe(0.125);
    expect(fromScrollRatio(0.125, 500, 100)).toBe(50);
    expect(toScrollRatio(50, 100, 100)).toBe(0);
  });

  it("相手の窓から受けて動かしたスクロールは、送り返さない", () => {
    expect(isScrollEcho(undefined, { left: 0, top: 120 })).toBe(false);
    expect(isScrollEcho({ left: 0, top: 120 }, { left: 0, top: 120 })).toBe(true);
    // 比率から戻した位置は端数が出るので、1px までは同じとみなす
    expect(isScrollEcho({ left: 0, top: 120.4 }, { left: 0, top: 121 })).toBe(true);
    // 人がそこから動かしたら送る
    expect(isScrollEcho({ left: 0, top: 120 }, { left: 0, top: 160 })).toBe(false);
    expect(isScrollEcho({ left: 0, top: 120 }, { left: 30, top: 120 })).toBe(false);
  });
});

describe("runtimeとstateとコマンド", () => {
  it("runtimeの読み書きと消去ができる", async () => {
    const root = await tempProject();
    expect(await readRuntime(root)).toBeNull();
    expect(await isRuntimeAlive(root)).toBe(false);
    await writeRuntime(root, { port: 1234, pid: process.pid, startedAt: "2026-01-01" });
    expect((await readRuntime(root))?.port).toBe(1234);
    expect(await isRuntimeAlive(root)).toBe(false);
    await clearRuntime(root);
    expect(await readRuntime(root)).toBeNull();
    await writeFile(join(root, ".uai", "runtime.json"), "{");
    await expect(readRuntime(root)).rejects.toThrow("runtime.json");
  });
  it("stateの読み書きとsnapshotコマンドが動く", async () => {
    const root = await tempProject();
    expect(await readState(root)).toEqual({ activeSnapshot: null });
    await writeState(root, { activeSnapshot: "test" });
    expect((await readState(root)).activeSnapshot).toBe("test");
    expect(await copyToBeforeCommand(root)).toBeTruthy();
    expect(await copyToAfterCommand(root)).toBeTruthy();
    await writeFile(join(root, ".uai", "state.json"), "{");
    await expect(readState(root)).rejects.toThrow("状態ファイル");
  });
  it("serveはinit前のルートを拒否する", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    expect(await serveCommand(root)).toBe(1);
  });
  it("openはinit前のルートを拒否する", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await expect(openProject(root, true)).rejects.toThrow("uai init を先に実行してください");
  });
  it("存在しないprototypeを監視しても例外にならず閉じられる", () => {
    const watcher = watchDirectory(join(process.cwd(), "missing"), () => undefined);
    expect(() => watcher.close()).not.toThrow();
  });
  it("prototypeのサブフォルダの変更を通知する", async () => {
    const root = await tempProject();
    const dir = join(root, ".uai", "prototype", "sub");
    await mkdir(dir, { recursive: true });
    let calls = 0;
    const watcher = watchDirectory(join(root, ".uai", "prototype"), () => { calls += 1; });
    await new Promise((resolveWait) => setTimeout(resolveWait, 700));
    await writeFile(join(dir, "a.css"), "body{}");
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 3000 });
    watcher.close();
  });
  it("1回の書き込みは1回だけ通知する(fs.watchとポーリングで二重にしない)", async () => {
    const root = await tempProject();
    const dir = join(root, ".uai", "prototype");
    let calls = 0;
    const watcher = watchDirectory(dir, () => { calls += 1; });
    await new Promise((resolveWait) => setTimeout(resolveWait, 700));
    await writeFile(join(dir, "index.html"), "<h1>一回だけ</h1>");
    await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
    expect(calls).toBe(1);
    watcher.close();
  });
  it("markNotifiedのあとは、その内容の変更を通知しない", async () => {
    const root = await tempProject();
    const dir = join(root, ".uai", "prototype");
    let calls = 0;
    const watcher = watchDirectory(dir, () => { calls += 1; });
    await new Promise((resolveWait) => setTimeout(resolveWait, 700));
    await writeFile(join(dir, "index.html"), "<h1>API が送る</h1>");
    await watcher.markNotified();
    await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
    expect(calls).toBe(0);
    await writeFile(join(dir, "index.html"), "<h1>そのあとの変更</h1>");
    await vi.waitFor(() => expect(calls).toBe(1), { timeout: 3000 });
    watcher.close();
  });
  it("監視中のフォルダを消して作り直しても、その後の変更を通知する", async () => {
    const root = await tempProject();
    const dir = join(root, ".uai", "before");
    await mkdir(dir, { recursive: true });
    let calls = 0;
    const watcher = watchDirectory(dir, () => { calls += 1; });
    await new Promise((resolveWait) => setTimeout(resolveWait, 700));
    await rm(dir, { recursive: true, force: true });
    await new Promise((resolveWait) => setTimeout(resolveWait, 700));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.html"), "<h1>戻った</h1>");
    await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
    const afterRecreate = calls;
    expect(afterRecreate).toBeGreaterThan(0);
    await writeFile(join(dir, "index.html"), "<h1>もう一度</h1>");
    await vi.waitFor(() => expect(calls).toBeGreaterThan(afterRecreate), { timeout: 3000 });
    watcher.close();
  });
});

describe("init", () => {
  it("ファイルを生成し既存ファイルをスキップする", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await initProject({ cwd: root, target: "web", agent: "claude" });
    expect(await readFile(join(root, ".uai", "prototype", "index.html"), "utf8")).toContain("home.screen");
    await initProject({ cwd: root, target: "web", agent: "claude" });
  });
  it("CLAUDE.mdと.mcp.jsonを冪等に更新する", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await initProject({ cwd: root, agent: "claude" });
    await initProject({ cwd: root, agent: "claude" });
    const claude = await readFile(join(root, "CLAUDE.md"), "utf8");
    expect(claude.match(/<!-- UAI:BEGIN -->/g)).toHaveLength(1);
    const mcp = JSON.parse(await readFile(join(root, ".mcp.json"), "utf8"));
    expect(mcp.mcpServers.uai.command).toBe("node");
  });
  it("uai.batのパスに二重バックスラッシュを使わない", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await initProject({ cwd: root, agent: "claude" });
    const bat = await readFile(join(root, "uai.bat"), "utf8");
    expect(bat).not.toContain("\\\\");
  });
  it("uai.batはASCIIだけで、絶対パスはlaunch.cjsに持たせる", async () => {
    const root = await tempProject();
    await rm(join(root, ".uai"), { recursive: true, force: true });
    await initProject({ cwd: root, agent: "claude" });
    const bat = await readFile(join(root, "uai.bat"), "utf8");
    expect(/^[\x00-\x7F]*$/.test(bat)).toBe(true);
    expect(bat).toContain(".uai\\launch.cjs");
    const launcher = await readFile(join(root, ".uai", "launch.cjs"), "utf8");
    expect(launcher).toContain("cli.js");
  });
});
