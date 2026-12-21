# AI エージェント向け UAI 自動セットアップ手順書

このドキュメントは、ユーザーから **「このリポジトリを見て、現在のプロジェクトに UAI を導入してほしい」** と依頼された AI エージェント（Claude Code / Codex / Cursor / Windsurf / Antigravity / Gemini CLI 等）が、インストールから初回モックの作成・起動確認までを一気通貫で完了するための実行手順書です。

上から順に実行してください。移植先がどうしても判定できない場合や、Node.js のバージョンが不足している場合を除き、途中で止まらず最後まで完遂してください。

---

## 重要な前提

1. **UAI 本体は対象プロジェクトの外にインストールする**
   対象プロジェクトのディレクトリ内に UAI リポジトリを `git clone` しないでください。
2. **既存アプリの本番コードは変更しない**
   UAI の導入で作るのは `.uai/`、起動スクリプト（`uai.bat`）、AI ガイド（`CLAUDE.md` / `AGENTS.md`）、必要に応じて `.mcp.json` だけです。
3. **動作要件**
   - Node.js **v22.0.0 以上**（`node -v` で確認）
   - OS: Windows / macOS / Linux

---

## Step 1: 環境と既存インストールを確認する

```bash
node -v
uai --help
```

- Node.js が v22 未満、または未インストールの場合は、ユーザーに Node.js 22 以上のインストールを案内して作業を止めてください。
- `uai --help` が正常に終了した場合は、Step 2 をスキップして **Step 3** に進んでください。

---

## Step 2: UAI 本体をインストールする

### 方法 A（推奨: 1 コマンドでグローバル導入）

```bash
npm install -g git+https://github.com/choco828/uai.git
```

※ ユーザーが指定したリポジトリ URL がある場合は、その URL を使ってください。`package.json` の `prepare` スクリプトによりビルドも自動で行われます。

### 方法 B（方法 A が権限エラーや環境都合で失敗した場合のフォールバック）

対象プロジェクトの**外**のディレクトリ（例: Windows は `%USERPROFILE%\tools\uai`、macOS / Linux は `~/.local/share/uai`）にクローンしてビルド・リンクします。

```bash
# 例 (macOS / Linux)
git clone https://github.com/choco828/uai.git ~/.local/share/uai
cd ~/.local/share/uai
npm install
npm run build
npm link
```

```powershell
# 例 (Windows PowerShell)
git clone https://github.com/choco828/uai.git "$env:USERPROFILE\tools\uai"
cd "$env:USERPROFILE\tools\uai"
npm install
npm run build
npm link
```

### インストール確認

```bash
uai --help
```

コマンド一覧が表示されれば本体インストールは完了です。

### （任意）Playwright Chromium の導入

UAI の基本機能（キャンバス比較、範囲指定、バケツ、要素移動、案くらべ、チェックポイント、デザイン確定、実アプリ移植支援）は **Playwright ブラウザなしで動作します**。

AI 自動評価（`uai_evaluate`）や実機・実画面比較（`uai_compare_real`）もすぐに使いたい場合のみ、UAI 本体のインストール先で以下を実行してください。

```bash
npx playwright install chromium
```

---

## Step 3: 対象プロジェクトを初期化する (`uai init`)

### 3-1. 移植先 (`--target`) を自動判定する

対象プロジェクトのルートを確認し、次の基準で `--target` を決めます。

| プロジェクトの特徴 | `--target` の値 |
|---|---|
| `Assets/` と `ProjectSettings/` があり、`.uxml` / `.uss`（UI Toolkit）を使っている | `unity-uitk` |
| `Assets/` と `ProjectSettings/` がある（uGUI） | `unity-ugui` |
| `build.gradle` / `build.gradle.kts` に `androidx.compose` がある | `compose` |
| 上記以外の Web アプリ / フロントエンド（`package.json`、HTML/CSS/React/Vue/Next 等） | `web` |

空のフォルダなど判定材料がない場合のみ、ユーザーに移植先を確認してください。

### 3-2. エージェント (`--agent`) を選ぶ

| 使用中のエージェント | `--agent` の値 | 自動生成・追記されるもの |
|---|---|---|
| Claude Code | `claude` | `CLAUDE.md` への追記 + `.mcp.json` の自動登録 |
| OpenAI Codex | `codex` | `AGENTS.md` への追記 |
| その他（Cursor / Windsurf / Antigravity / Gemini CLI 等） | `generic` | `AGENTS.md` への追記（CLI 中心のガイド） |

### 3-3. 対象プロジェクトのルートで実行する

```bash
uai init --target <target> --agent <agent>
```

これにより、`.uai/config.json`、`.uai/before/`、`.uai/prototype/`、`.uai/.gitignore`、`.uai/launch.cjs`、`uai.bat`、および AI 向けガイドが生成されます。

---

## Step 4: MCP サーバーとスキルをセットアップする（環境に応じて）

UAI は **MCP** と **CLI** の両方で操作できます。MCP に対応したエージェントでは登録しておくと、指示の取得・評価・移植キュー管理までスムーズに行えます。

### MCP サーバーの登録方法

- **Claude Code**: `uai init --agent claude` が `.mcp.json` を自動生成するため追加設定は不要です。
- **Codex CLI**:
  ```bash
  codex mcp add uai -- uai mcp
  ```
- **Cursor / Windsurf / Cline / Antigravity / その他の MCP クライアント**:
  利用中のクライアントの MCP 設定に次を追加します（クライアントが対応していれば設定ツール経由で登録、手動が必要な場合はユーザーに案内してください）。
  ```json
  {
    "mcpServers": {
      "uai": {
        "command": "uai",
        "args": ["mcp"]
      }
    }
  }
  ```
  ※ `uai` が PATH から見つからない環境では、`command` を `"node"`、`args` を `["<UAI本体の絶対パス>/dist/cli.js", "mcp"]` にしてください。
- **MCP を使わない環境**: CLI コマンド（`uai open`, `uai verify`, `uai copy-to-before`, `uai copy-to-after`, `uai debug-values`, `uai board`, `uai variant`）のみでそのまま利用できます。

### スキルファイルの導入（任意・推奨）

このリポジトリの [`skills/uai/SKILL.md`](../skills/uai/SKILL.md) をエージェントのスキルフォルダに配置すると、別プロジェクトでも「UAI を入れて」「UAI の指示を反映して」「UAI のお題に案を置いて」といった依頼だけで自律的に動けるようになります。

---

## Step 5: 初回モックを作成する

1. まず対象プロジェクトに生成された `.uai/prototype/UAI_CONVENTIONS.md` を全文読んでください。
2. **既存の UI がある場合（逆移植）**:
   - アプリの主要画面（まず 1〜2 画面、またはユーザーが指定した画面）のコードを読み取り、見た目を忠実に HTML モックとして `.uai/prototype/` に再現します（初期サンプルの `index.html` / `settings.html` を置き換えます）。
   - 以下の規約を守ってください:
     - 素の HTML / CSS と最小限の JS だけで書く（ビルド不要）。データはダミーにし、実通信やビジネスロジックは入れない。
     - 色・余白・角丸・フォント・イージングなどのトークンは `.uai/prototype/tokens.css` の CSS 変数に定義する。
     - 画面内の主要要素には、安定した `data-uai-id` と、実アプリ側の対応先を示す `data-uai-target` を付ける（書式は `UAI_CONVENTIONS.md` に従う）。
     - アニメーションは CSS または Web Animations API のみを使う（UAI の倍速・一時停止・コマ送りに対応させるため）。
     - 演出トリガーや調整したいパラメータがあれば、JS で `uai.panel(...)` を呼び出してデバッグ用ミニウィンドウに出す。
   - モックが書けたら、変更前と内容を揃えます:
     ```bash
     uai copy-to-before
     ```
3. **既存の UI がまだ無い場合**:
   - ユーザーが作りたい画面を伝えていれば `.uai/prototype/` に初期モックを作成して `uai copy-to-before` で揃えます。
   - 具体的な画面指定がまだ無ければ、初期サンプルのまま進めて構いません。

---

## Step 6: マッピング検証と起動確認を行う

1. `data-uai-target` と実アプリ側の対応を検証します（既存 UI を逆移植した場合）:
   ```bash
   uai verify
   ```
   `missing` が報告されたら、実アプリ側のパスやシンボル名に合わせて `data-uai-target` を修正し、再度 `uai verify` で確認します。
2. サーバーを起動して動作確認します:
   ```bash
   uai open
   ```
   ※ ブラウザを起動できない環境（リモートサーバー・CI・サンドボックス等）では `uai open --no-browser` を使い、出力された `http://127.0.0.1:<port>/` をユーザーに伝えてください。

---

## Step 7: ユーザーへ完了報告をする

セットアップが完了したら、以下を簡潔に伝えてください。

1. **導入完了した内容**: `uai` CLI のインストール、初期化設定（`--target` / `--agent`）、MCP 設定状況、作成したモックファイル、`uai verify` の結果。
2. **UAI の開き方**:
   - Windows: プロジェクト直下の `uai.bat` を実行、またはターミナルで `uai open`
   - macOS / Linux: ターミナルで `uai open`
3. **次の使い方**:
   - ブラウザのキャンバス上で「変更前」「変更後」を見比べながら、範囲指定（`R`）・バケツ（`B`）・要素移動（`V`）・ペンで修正依頼を書けます。
   - 修正を書いたらチャットで **「UAI のモック修正を反映して」** と伝えるだけで、AI が `.uai/prototype/` を更新します。
   - 画面を右クリックして **「この画面でデザイン確定」** を押したあと、**「UAI の採用内容を実アプリへ移植して」** と伝えると、実アプリコードへ反映されます。

---

## アップデート手順（「UAI を最新版に更新して」と言われた場合）

既存の `.uai/` データ（モック・チェックポイント・キャンバス配置など）は保持したまま、本体とガイドだけを更新します。

1. **現在の導入場所を確認する**
   - `which uai`（Windows PowerShell は `(Get-Command uai).Source`）や `npm ls -g uai --depth=0` で、グローバル導入か `git clone` + `npm link` かを確認します。
2. **UAI 本体を更新する**
   - **`npm install -g` で導入されている場合**:
     ```bash
     npm install -g git+https://github.com/choco828/uai.git
     ```
   - **`git clone` + `npm link` で導入されている場合**（クローン先ディレクトリで実行）:
     ```bash
     git pull
     npm install
     npm run build
     ```
3. **プロジェクトの AI ガイドを最新化する（任意・推奨）**
   - 対象プロジェクトのルートで、既存の `--target` / `--agent` に合わせて `uai init --target <target> --agent <agent>` を再実行します。
   - 既存の `.uai/prototype/` や `.uai/config.json` はスキップされ、`CLAUDE.md` / `AGENTS.md` の `<!-- UAI:BEGIN -->`〜`<!-- UAI:END -->` ブロックだけが最新化されます。
   - 本体のインストール場所が変わった場合は、古い `.uai/launch.cjs` を削除してから `uai init` を実行してください。
4. **スキルを更新する（配置している場合）**
   - `skills/uai/SKILL.md` をエージェントのスキルフォルダにコピーしている場合は、最新版で上書きします。
5. **サーバーを再起動する**
   - すでに UAI サーバーが起動している場合（`.uai/runtime.json` の PID が生きている場合）は停止してから `uai open` で再起動し、更新完了をユーザーへ報告します。
