import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import { join, resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { info } from "../core/log.js";
import { DEFAULT_CONFIG, UaiConfig, writeConfig } from "../core/config.js";
import { getConventions, UaiTarget } from "../core/templates.js";
import { ensureBefore } from "../core/sides.js";

export interface InitOptions {
  target?: UaiTarget;
  agent?: "claude" | "codex" | "generic";
  cwd?: string;
}

export async function initProject(options: InitOptions = {}): Promise<string[]> {
  const root = resolve(options.cwd || process.cwd());
  const target = options.target || "web";
  const agent = options.agent || "claude";
  const created: string[] = [];
  await mkdir(join(root, ".uai", "prototype"), { recursive: true });

  if (!await exists(join(root, ".uai", "config.json"))) {
    const config: UaiConfig = { ...DEFAULT_CONFIG, target };
    await writeConfig(root, config);
    created.push(".uai/config.json");
  } else {
    created.push(".uai/config.json（既存のためスキップ）");
  }

  await writeIfMissing(root, join(root, ".uai", ".gitignore"), "snapshots/\nbackups/\ncheckpoints/\nreports/\nruntime.json\nstate.json\nadopted/\nboards/*/board.lock\nboards/*/*.tmp\n", created);
  await writeIfMissing(root, join(root, ".uai", "prototype", "index.html"), homeHtml(), created);
  await writeIfMissing(root, join(root, ".uai", "prototype", "settings.html"), settingsHtml(), created);
  await writeIfMissing(root, join(root, ".uai", "prototype", "tokens.css"), tokensCss(), created);
  await writeIfMissing(root, join(root, ".uai", "prototype", "app.css"), appCss(), created);
  await writeIfMissing(root, join(root, ".uai", "prototype", "UAI_CONVENTIONS.md"), getConventions(target), created);
  const beforeExisted = await exists(join(root, ".uai", "before"));
  await ensureBefore(root);
  if (!beforeExisted) created.push(".uai/before");

  const cliPath = resolve(dirname(fileURLToPath(import.meta.url)), "..", "cli.js");
  // cmd.exe は bat を OEM コードページで読むため、日本語を含む絶対パスを bat に直接書くと文字化けする。
  // bat は ASCII だけにし、絶対パスは UTF-8 で読める launch.cjs に持たせる。
  await writeIfMissing(root, join(root, ".uai", "launch.cjs"), launcherScript(cliPath), created);
  await writeIfMissing(root, join(root, "uai.bat"), `@echo off\r\ncd /d "%~dp0"\r\nnode "%~dp0.uai\\launch.cjs" open\r\n`, created);
  await updateAgentGuide(root, agent);
  if (agent === "claude") await updateMcpConfig(root, cliPath);

  info("UAI プロジェクトを初期化しました。");
  for (const item of created) info(`- ${item}`);
  if (agent !== "claude") info(".mcp.json の登録は Claude Code 以外では次の設定を手動で追加してください:");
  if (agent !== "claude") info(`  uai mcp  (または node ${cliPath} mcp)`);
  info("次の手順: Windows では uai.bat、macOS / Linux では uai open を実行してください。");
  return created;
}

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; } catch { return false; }
}

async function writeIfMissing(root: string, path: string, content: string, created: string[]): Promise<void> {
  const relativePath = relative(root, path).replace(/\\/g, "/");
  if (await exists(path)) {
    created.push(`${relativePath}（既存のためスキップ）`);
    return;
  }
  await writeFile(path, content, "utf8");
  created.push(relativePath);
}

async function updateAgentGuide(root: string, agent: "claude" | "codex" | "generic"): Promise<void> {
  const filename = agent === "claude" ? "CLAUDE.md" : "AGENTS.md";
  const path = join(root, filename);
  let text = "";
  try { text = await readFile(path, "utf8"); } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`AI ガイドを読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  const begin = "<!-- UAI:BEGIN -->";
  const end = "<!-- UAI:END -->";
  const guide = `${begin}\n${agentGuide(agent)}\n${end}`;
  const start = text.indexOf(begin);
  const finish = text.indexOf(end);
  let next: string;
  if (start >= 0 && finish >= start) next = `${text.slice(0, start)}${guide}${text.slice(finish + end.length)}`;
  else next = text ? `${text.trimEnd()}\n\n${guide}\n` : `${guide}\n`;
  await writeFile(path, next, "utf8");
}

function agentGuide(agent: "claude" | "codex" | "generic"): string {
  const toolList = agent === "generic"
    ? "- CLI コマンド: `uai open`、`uai copy-to-before`、`uai copy-to-after`、`uai verify`、`uai debug-values`、`uai board list`、`uai board show <お題>`、`uai variant add <お題> <フォルダ> --model <モデル名> --effort <エフォート>`、`uai variant update <お題> <文字> [<フォルダ>] [--model <モデル名>] [--effort <エフォート>]`"
    : "- MCP ツール一覧: `uai_open`、`uai_status`、`uai_copy_after_to_before`、`uai_copy_before_to_after`、`uai_get_instructions`、`uai_set_instruction_status`、`uai_board_list`、`uai_board_show`、`uai_variant_add`、`uai_variant_update`、`uai_port_queue`、`uai_port_diff`、`uai_mark_ported`、`uai_verify_mapping`、`uai_compare_real`、`uai_list_scenarios`、`uai_save_scenario`、`uai_evaluate`、`uai_get_report`、`uai_get_debug_values`";
  const copyAfter = agent === "generic" ? "`uai copy-to-before`（MCP なら `uai_copy_after_to_before`）" : "`uai_copy_after_to_before`";
  const copyBefore = agent === "generic" ? "`uai copy-to-after`（MCP なら `uai_copy_before_to_after`）" : "`uai_copy_before_to_after`";
  const openCmd = agent === "generic" ? "`uai open`（MCP なら `uai_open`）" : "`uai_open`";
  return `# UAI の使い方

UAI は 1 枚のキャンバスです。変更前の窓(\`.uai/before/\`)と変更後の窓(\`.uai/prototype/\`、正本)を自由に動かして比べます。
採用は人が窓の右クリックから選びます。AI が採用しません。
- 変更後を変更前にそろえたいとき: ${copyAfter}
- 変更前に戻したいとき: ${copyBefore}
- 上書きされた側は \`.uai/backups/\` に退避されます。
- モックの約束事は \`.uai/prototype/UAI_CONVENTIONS.md\` を確認してください。
- 人に見せるときは ${openCmd} を実行してください。
${toolList}

## 案くらべ
- 人が変更後の窓で要素を右クリックし「この部品でお題を作る」と、キャンバスの下に原案のカードとお題の列ができます。
- 利用者が別の AI エージェントに依頼文を渡して案を作ります。UAI は AI を選んだり起動したりしません。
- AI がやること:
  1. ${agent === "generic" ? "`uai board show <お題>`" : "`uai_board_show`"}で、お題の対象 ID、原案、トークン、カードごとの指示を読む。
  2. 作業フォルダに \`part.html\` / \`part.css\` / \`part.js\` を作る。
  3. ${agent === "generic" ? "`uai variant add <お題> <フォルダ> --model <モデル名> --effort <エフォート>`" : "`uai_variant_add`"}で案を置く。model と effort には自分のモデル名とエフォートを正直に書く。
  4. カードの指示があれば反映し、${agent === "generic" ? "`uai variant update`" : "`uai_variant_update`"}で案を更新し、指示の状態を done にする。
- \`.uai/prototype/\` は案を置く場所ではないので、直接直さない。
- 案の決まり: \`part.html\` はルート要素 1 つだけで、そのルートに対象の \`data-uai-id\` を付ける。CSS セレクタは \`[data-uai-id="<対象>"]\` で始める。新しい色や値はルート要素の上で CSS 変数として定義し、\`tokens.css\` に触らない。

## デバッグ用ミニウィンドウ
- 演出の確認用ボタンや、調整したい数値（揺れの強さ、時間など）はモックの \`uai.panel()\` APIでミニウィンドウに出す。
- 数値は CSS 変数かモック内の変数に入れ、スライダーから書き換える。
- 人が調整した値は \`uai_get_debug_values\`（CLIでは \`uai debug-values\`）で読み、実アプリへ移植する。

## 人から「UAI の指示を反映して」と言われたら
1. \`uai_get_instructions\` で未対応(pending)の指示を取得する。
2. 各指示を \`in_progress\` にする。
3. \`elements[].id\` / \`target\` を手掛かりに \`.uai/prototype/\`(変更後)を編集する。
4. 終わった指示を \`done\` にする。
5. \`uai_open\` で人に確認してもらう。

## 仮の変更(edit)の読み方
- bucket / token: \`tokens.css\` の指定された変数を書き換える。
- bucket / element: 指定要素のスタイルを変更する。
- reorder / reparent: HTML 内の要素の順番と親子関係を変更する。
- offset: margin をずらす。移植先が Unity の場合はアンカーのオフセットを調整する。
- 移植先の約束事は \`.uai/prototype/UAI_CONVENTIONS.md\` に従う。

## 採用内容を実アプリへ移植する手順
1. uai_port_queue で未移植の採用を確認する。
2. uai_port_diff で変更内容を見る。
3. uai_verify_mapping で対応表を確認する。missing があれば data-uai-target を直すか、人に確認する。
4. UAI_CONVENTIONS.md に従って実アプリへ移植する。
5. 実アプリの画面を uai_compare_real で比べる。Android は source=android、Unity はエディターで保存した画像を source=image、Web は source=url を使う。
6. 差がなくなったら uai_mark_ported を呼ぶ。

## AI による評価
- UI を変えたら \`uai_evaluate\`(段階 0)で、変更前と比べて問題が増えていないか確認する。
- 見た目の判断が必要なときだけ段階 1 にし、画像はサブエージェントに見せる。
- 採用するかどうかは人が決めるので、レポートの要約をチャットで短く伝える。
- シナリオが無ければ、\`uai_save_scenario\` で主要な操作の流れを作っておく。`;
}

async function updateMcpConfig(root: string, cliPath: string): Promise<void> {
  const path = join(root, ".mcp.json");
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(await readFile(path, "utf8")); } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw new Error(`.mcp.json を読み込めませんでした: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  const servers = typeof json.mcpServers === "object" && json.mcpServers ? json.mcpServers as Record<string, unknown> : {};
  const next = { ...json, mcpServers: { ...servers, uai: { command: "node", args: [cliPath, "mcp"] } } };
  await writeFile(path, `${JSON.stringify(next, null, 2)}\n`, "utf8");
}

function launcherScript(cliPath: string): string {
  return `// uai init が生成した起動スクリプト。UAI 本体の場所が変わったら uai init をやり直すか、下のパスを書き換える。
const { spawn } = require("node:child_process");
const cli = ${JSON.stringify(cliPath)};
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit" });
child.on("error", (error) => { process.stderr.write("UAI を起動できませんでした: " + error.message + "\\n"); process.exit(1); });
child.on("exit", (code) => process.exit(code ?? 0));
`;
}

function homeHtml(): string {
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ホーム</title><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="app.css"></head>
<body><main data-uai-id="home.screen" data-uai-target="HomeScreen"><header data-uai-id="home.header"><h1>ホーム</h1></header><button id="open-settings" data-uai-id="home.settings-link">設定へ</button><button id="panel-button" data-uai-id="home.panel-button">パネルを開く</button><section id="panel" class="panel" data-uai-id="home.panel">設定パネル</section></main><script>document.querySelector("#open-settings").addEventListener("click",()=>location.href="settings.html");document.querySelector("#panel-button").addEventListener("click",()=>document.querySelector("#panel").classList.toggle("open"));</script></body></html>`;
}

function settingsHtml(): string {
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>設定</title><link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="app.css"></head>
<body><main data-uai-id="settings.screen" data-uai-target="SettingsScreen"><h1>設定</h1><a href="index.html" data-uai-id="settings.home-link">ホームへ</a><label>通知<input type="checkbox" data-uai-id="settings.notifications"></label></main></body></html>`;
}

function tokensCss(): string {
  return `:root{--bg:#10131a;--surface:#1a1f2b;--text:#f5f7fb;--primary:#66a3ff;--space-sm:8px;--space-md:16px;--radius-md:12px;--ease-standard:cubic-bezier(.2,.8,.2,1);}`;
}

function appCss(): string {
  return `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:sans-serif}main{display:flex;flex-direction:column;gap:var(--space-md);padding:var(--space-md)}button,input{font:inherit}button{padding:12px 16px;border:0;border-radius:var(--radius-md);background:var(--primary);color:#06101f;transition:transform 180ms var(--ease-standard),background 180ms var(--ease-standard)}button:active{transform:scale(.96)}.panel{max-height:0;overflow:hidden;opacity:0;padding:0 var(--space-md);background:var(--surface);transition:max-height 300ms var(--ease-standard),opacity 180ms var(--ease-standard),padding 300ms var(--ease-standard)}.panel.open{max-height:240px;opacity:1;padding:var(--space-md)}a{color:var(--primary)}`;
}
