# UAI

> Local visual workbench for co-designing UI with AI agents on synchronized HTML mocks before porting to Unity, Android Jetpack Compose, or Web.

AI と一緒に UI を作るためのローカルツールです（Windows / macOS / Linux 対応）。
UI の変更を **HTML モックの上で試し → 変更前と変更後を同期操作で見比べ → 採用 → 実アプリ（Unity / Android Compose / Web）へ移植** という流れで進めます。

---

## クイックスタート（AI に任せて導入する）

**人間が手動でセットアップする必要はありません。**
お使いの AI エージェント（Claude Code / Codex / Cursor / Windsurf / Antigravity / Gemini CLI など）に、このリポジトリの URL を渡して次のように伝えるだけで、インストール・設定・初回モック作成まで AI が自動で進めます。

```text
https://github.com/choco828/uai
このリポジトリを読んで、いま開いているプロジェクトに UAI を導入して使える状態にしてください。
```

> **AI エージェントの方へ（For AI Agents）**
> ユーザーからこのリポジトリの導入を依頼されたら、完全な実行手順書 **[docs/AI_SETUP.md](docs/AI_SETUP.md)** を読み、Step 1〜Step 7 を順番に実行してください。
> 要約:
> 1. Node.js 22+ を確認し、`uai --help` が無ければ `npm install -g git+https://github.com/choco828/uai.git`（失敗時はプロジェクト外に `git clone` → `npm install && npm run build && npm link`）でインストール
> 2. 対象プロジェクトの移植先（`unity-ugui` / `unity-uitk` / `compose` / `web`）を判定して `uai init --target <移植先> --agent <claude|codex|generic>` を実行
> 3. 環境に応じて MCP サーバー（`uai mcp`）および任意で [skills/uai/SKILL.md](skills/uai/SKILL.md) を登録
> 4. 既存 UI があれば `.uai/prototype/UAI_CONVENTIONS.md` に従って `.uai/prototype/` へ逆移植し、`uai copy-to-before` で変更前と同期
> 5. `uai verify` でマッピングを検証し、`uai open`（ヘッドレス環境は `--no-browser`）で起動してユーザーへ報告

---

## 手動セットアップ

自分でセットアップする場合は、以下の手順で導入できます。

### 動作要件

- **Node.js v22.0.0 以上**
- OS: Windows / macOS / Linux

### 1. UAI 本体のインストール

**方法 A: 1 コマンドでグローバル導入（推奨）**

```bash
npm install -g git+https://github.com/choco828/uai.git
```

**方法 B: クローンしてローカルからリンク**

対象プロジェクトの**外**のフォルダにクローンしてビルドします。

```bash
git clone https://github.com/choco828/uai.git uai
cd uai
npm install
npm run build
npm link
```

インストール確認:

```bash
uai --help
```

> **AI 自動評価・実機比較を使う場合（任意）**
> 基本の比較・キャンバス編集・案くらべ・チェックポイントは追加設定なしで動きます。`uai_evaluate` や `uai_compare_real` を使う場合のみ、UAI 本体ディレクトリで `npx playwright install chromium` を実行してください。

### 2. プロジェクトの初期化

UAI を使いたいプロジェクトのルートで実行します。

```bash
uai init --target <unity-ugui|unity-uitk|compose|web> --agent <claude|codex|generic>
```

| オプション | 選択肢 | 説明 |
|---|---|---|
| `--target` | `unity-ugui` / `unity-uitk` / `compose` / `web` | 移植先（既定: `web`） |
| `--agent` | `claude` / `codex` / `generic` | AI 向けガイドと MCP 設定の出力形式（既定: `claude`） |

### 3. MCP サーバーの登録（任意・推奨）

- **Claude Code**: `uai init --agent claude` で `.mcp.json` が自動作成されます。
- **Codex CLI**:
  ```bash
  codex mcp add uai -- uai mcp
  ```
- **Cursor / Windsurf / Cline / Antigravity / その他 MCP 対応クライアント**:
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
- **MCP を使わない環境**: すべての基本操作は CLI コマンドでも実行できます。
- **スキル対応エージェント**: [skills/uai/SKILL.md](skills/uai/SKILL.md) をスキルフォルダに配置すると、自然言語の依頼で UAI の導入・修正反映・案くらべ・移植を自動実行できます。

### 4. UAI を開く

- **Windows**: プロジェクト直下に生成された `uai.bat` を実行、または `uai open`
- **macOS / Linux**: プロジェクトルートで `uai open`

---

## 最新版へのアップデート

AI エージェントに「UAI を最新版に更新して」と伝えるか、以下のコマンドで更新できます（既存の `.uai/` 配下のモックや履歴はそのまま残ります）。

- **`npm install -g` で導入した場合**:
  ```bash
  npm install -g git+https://github.com/choco828/uai.git
  ```
- **`git clone` + `npm link` で導入した場合**（クローン先フォルダで実行）:
  ```bash
  git pull
  npm install
  npm run build
  ```

更新後、プロジェクト内の AI ガイド（`CLAUDE.md` / `AGENTS.md`）を最新化したい場合はプロジェクトルートで `uai init` を再実行してください（既存モックや `config.json` は上書きされません）。起動中の UAI サーバーがある場合は再起動してください。

---

## 主な機能

- **1 枚の無限キャンバス**: 変更前（`.uai/before/`）と変更後（`.uai/prototype/`）を自由な窓として配置し、ズーム・パン・レイヤー管理・スナップ・複数選択で作業できます
- **同期比較 & チェックポイント**: クリック・入力・スクロール・画面遷移を `data-uai-id` で同期。変更前のタイトルバーから過去のチェックポイント（初回・確定時・手動保存）へ切り替え・復元できます
- **案くらべ（Boards）**: 要素を右クリックして「お題」を作り、複数モデル・別案のカードを並べて比較・仮当て・モック反映ができます
- **直感的な修正指示ツール**:
  - **範囲指定 (`R`)**: 囲んだ要素をスタイル付き YAML にしてコメント付き修正依頼を作成
  - **バケツ (`B`)**: 要素の色や `tokens.css` のデザイントークンを塗り替え（スポイト付き）
  - **選択ツール (`V`)**: 窓やカードの中で要素を並べ替え・付け替え・4px グリッド移動（`Ctrl+Z` で戻せる）
  - **操作ツール (`I`)**: 窓やカード内のボタン・入力をそのまま操作
  - **メモ・参考画像・ペン**: 付箋、画像の貼り付け/D&D、手書きペンで囲んで修正依頼を作成
- **アニメーション & 端末プリセット**: 0.05〜4 倍速・一時停止・コマ送り・シーク、Pixel 8 / iPhone 15 / ゲーム縦横 / デスクトップなどのプリセット
- **デバッグ用ミニウィンドウ**: モックの JS から `uai.panel(...)` でボタン・スライダー・トグルを出し、調整した数値を `uai debug-values` / `uai_get_debug_values` で実アプリへ引き継ぎ
- **AI 自動評価 & 実アプリ移植支援**: 操作シナリオでの自動評価（はみ出し・重なり・コントラスト・タップ領域）、デザイン確定時の差分キュー、`uai verify` によるマッピング検証、実機/URL/画像との比較

---

## CLI コマンド一覧

| コマンド | 内容 |
|---|---|
| `uai init [--target ...] [--agent ...]` | プロジェクトに `.uai/`・ガイド・起動スクリプトを初期設定 |
| `uai open [--no-browser]` | ローカルサーバー（`127.0.0.1`）を起動してブラウザで開く |
| `uai serve` | ローカルサーバーをフォアグラウンドで起動 |
| `uai copy-to-before` (`uai snapshot`) | 変更後の内容で変更前を置き換える（退避あり） |
| `uai copy-to-after` | 変更前の内容で変更後を置き換える（却下・退避あり） |
| `uai verify` | モックの `data-uai-target` が実アプリに存在するかを検証 |
| `uai debug-values` | デバッグ用ミニウィンドウで調整した値を JSON で出力 |
| `uai board list` / `uai board show <お題>` | 案くらべのお題一覧・詳細とルールを JSON で取得 |
| `uai variant add <お題> <フォルダ> --model <名前> --effort <値>` | お題に新しい案を追加 |
| `uai variant update <お題> <文字> [<フォルダ>] [--model ...] [--effort ...]` | 既存の案を更新 |
| `uai mcp` | stdio 経由の MCP サーバーを起動（AI 用） |

## AI が使う MCP ツール一覧

| ツール | 用途 |
|---|---|
| `uai_open` / `uai_status` | サーバー起動、状態とフォルダパスの確認 |
| `uai_copy_after_to_before` / `uai_copy_before_to_after` | 変更前・変更後フォルダの同期 |
| `uai_get_instructions` / `uai_set_instruction_status` | モック修正依頼の取得と状態更新（`pending` → `in_progress` → `done`） |
| `uai_board_list` / `uai_board_show` / `uai_variant_add` / `uai_variant_update` | 案くらべのお題参照・案の追加/更新 |
| `uai_get_debug_values` | デバッグ用ミニウィンドウで調整された値の取得 |
| `uai_list_scenarios` / `uai_save_scenario` / `uai_evaluate` / `uai_get_report` | シナリオによる UI 自動評価（段階 0: テキスト、段階 1: 切り抜き画像、段階 2: 全体画像） |
| `uai_port_queue` / `uai_port_diff` / `uai_mark_ported` | デザイン確定済みの移植待ち一覧・差分取得・完了記録 |
| `uai_verify_mapping` / `uai_compare_real` | `data-uai-target` の検証と、実機（Android adb / 画像 / URL）画面との比較 |

---

## 開発・テスト

```bash
npm install
npm run build
npm test          # Vitest（ユニットテスト + カバレッジ）
npm run test:e2e  # Playwright E2E（初回は npx playwright install chromium が必要）
```

詳しい仕様は [docs/SPEC.md](docs/SPEC.md)、AI 向け自動導入ガイドは [docs/AI_SETUP.md](docs/AI_SETUP.md) を参照してください。

## ライセンス

[MIT License](LICENSE)
