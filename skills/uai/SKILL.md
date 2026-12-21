---
name: uai
description: ローカル UI 共同制作ツール UAI（HTML モック上で変更前後を同期比較・案くらべし、採用したデザインを実アプリへ移植する）の導入と日々の運用を行う。「UAI を入れて」「UAI を導入して」「UAI を作って」「UAI を更新して」「UAI で UI を直したい」「UAI の指示を反映して」「UAI のお題に案を置いて」「UAI の採用内容を移植して」と言われたときに使う。
---

# UAI の導入と運用

UAI は、AI と一緒に UI を作るためのローカルツールです。
変更前（`.uai/before/`）と変更後（`.uai/prototype/`、正本）の 2 つの HTML モックを 1 枚の無限キャンバス上に並べて比較・検証し、人が確定したデザインだけを実アプリ（Unity / Jetpack Compose / Web）へ移植します。

---

## 1. プロジェクトへの導入（「UAI を入れて」「UAI を作って」）

いま開いているプロジェクトに UAI を導入します（UAI 本体を作り直すわけではありません）。

1. `uai --help` で `uai` コマンドが使えるか確認する。
   - 無ければ UAI 本体をインストールする（対象プロジェクトの**外**に配置すること）。
     - `npm install -g git+https://github.com/choco828/uai.git`
     - または任意フォルダへ `git clone` → `npm install && npm run build && npm link`
   - Node.js v22 以上が必要。
2. 移植先 (`--target`) を判定する。
   - `Assets/` + `ProjectSettings/` があり `.uxml` / `.uss` を使用 → `unity-uitk`
   - `Assets/` + `ProjectSettings/` がある → `unity-ugui`
   - `build.gradle(.kts)` に `androidx.compose` がある → `compose`
   - それ以外の Web アプリ → `web`
   - 判定できなければ利用者に確認する。
3. プロジェクトのルートで `uai init --target <移植先> --agent <claude|codex|generic>` を実行する。
4. 生成された `.uai/prototype/UAI_CONVENTIONS.md` を読む。
5. 既存の UI があれば、見た目を忠実に逆移植して `.uai/prototype/` にモックを作り（初期サンプルは置き換える）、`uai copy-to-before` で変更前にも同じ内容を揃える。
   - 素の HTML / CSS と最小限の JS のみ。デザイントークンは `tokens.css` の CSS 変数に置く。
   - 主要要素に `data-uai-id`（安定 ID）と `data-uai-target`（実アプリ側の対応先）を付ける。
   - アニメーションは CSS と Web Animations API のみ。
   - 既存 UI が無ければ初期サンプルのまま、または要件に沿った初期モックから始める。
6. 既存 UI を逆移植した場合は `uai verify` で `data-uai-target` の解決を確認し、`missing` を直す。
7. `uai open`（ヘッドレス環境なら `uai open --no-browser`）で起動確認し、開き方（Windows は `uai.bat` / 全 OS で `uai open`）を利用者に伝える。

---

## 2. モックの編集とデバッグ用ミニウィンドウ

- 変更前: `.uai/before/`、変更後（正本）: `.uai/prototype/`。保存するとブラウザに自動反映される。
- 採用（デザイン確定）は利用者がキャンバス上で窓を右クリックして選ぶ。AI が勝手に採用しない。
- 両方を揃えたいとき: `uai copy-to-before`（変更後 → 変更前）または `uai copy-to-after`（変更前 → 変更後）。上書きされた側は `.uai/backups/` に退避される。
- 演出の確認ボタンや調整したい数値（揺れの強さ、時間など）は、モックの JS で `uai.panel(...)` を呼んでデバッグ用ミニウィンドウに出す。
  ```js
  uai.panel("ダメージ演出")
    .button("ダメージを与える", () => playDamage())
    .slider("揺れの強さ", { min: 0, max: 30, step: 1, value: 8, unit: "px" }, (v) => {
      document.documentElement.style.setProperty("--shake", v + "px");
    })
    .toggle("スローモーション", false, (on) => { /* ... */ });
  ```
- 利用者がスライダーで調整した値は `uai_get_debug_values`（CLI: `uai debug-values`）で取得し、実アプリへ移植する。

---

## 3. モック修正指示の反映（「UAI の指示を反映して」）

1. MCP ツール `uai_get_instructions`（status: `pending`）で未対応の指示を取得する（MCP が無い場合は `.uai/instructions.json` を読むか、利用者がコピーした YAML を参照する）。
2. 着手した指示を `uai_set_instruction_status` で `in_progress` にする。
3. `elements[].id` / `target` / `edit` を手掛かりに `.uai/prototype/` を編集する。
   - `bucket` + `token`: `tokens.css` の該当 CSS 変数を更新。
   - `bucket` + `element`: 該当要素のスタイルを更新。
   - `reorder` / `reparent`: HTML の要素順序や親子構造を更新。
   - `offset`: `margin` 等を調整（移植先の約束事は `UAI_CONVENTIONS.md` に従う）。
4. 完了した指示を `done` にする。
5. 可能なら `uai_evaluate`（段階 0）で問題が増えていないか確認し、`uai_open`（または `uai open`）で利用者に確認してもらう。

---

## 4. 案くらべ（「UAI のお題 <名前> に案を置いて」）

1. `uai_board_show`（CLI: `uai board show <お題>`）でお題の対象 ID、原案 HTML、スタイルシート、トークン、既存の案、カードごとの指示、ルールを読む。
2. 作業用の一時フォルダ（`.uai/` の**外**）に案のファイルを作成する。
   - `part.html`: ルート要素は 1 つだけ。ルートに対象と同じ `data-uai-id` を付ける（`html` / `head` / `body` は含めない）。
   - `part.css`: セレクタはすべて `[data-uai-id="<対象>"]` で始める（`:root`、`body`、`*`、`@import` は不可）。新しい色や寸法はルート要素上の CSS 変数で定義し、`tokens.css` には触らない。
   - `part.js`（任意）: 部品の動き。調整値は `uai.panel(...)` に出してよい。
3. `uai_variant_add`（CLI: `uai variant add <お題> <フォルダ> --model <モデル名> --effort <エフォート>`）で案を置く。`model` と `effort` にはあなた自身のモデル名と推論の強さを正直に書く。
   - 既存案の修正なら `uai_variant_update`（CLI: `uai variant update <お題> <文字> <フォルダ> --model ... --effort ...`）を使い、対応したカード指示を `done` にする。
   - 「B をもとに新しい案を」なら `.uai/boards/<お題>/variants/B/` を読んで改変し、新しい案として `add` する。
4. 置いた案の文字（A, B ...）を利用者に伝える。`.uai/prototype/` は直接書き換えない。

---

## 5. 採用内容の実アプリへの移植（「UAI の採用内容を移植して」）

1. `uai_port_queue` で未移植の確定項目を確認する。
2. `uai_port_diff` で差分全文を確認する。
3. `uai_verify_mapping`（CLI: `uai verify`）で対応表を確認し、`missing` があれば直すか利用者に確認する。
4. `.uai/prototype/UAI_CONVENTIONS.md` に従って実アプリへ移植する。デバッグ値があれば `uai_get_debug_values` も反映する。
5. 実アプリの画面を `uai_compare_real`（Android: `source="android"`、Unity: `source="image"`、Web: `source="url"`）で比較する。
6. 差がなくなったら `uai_mark_ported` で移植済みにする。

---

## 6. 最新版へのアップデート（「UAI を更新して」「UAI をアップデートして」）

1. 導入方法に合わせて UAI 本体を更新する（`.uai/` のモックや履歴は消えない）。
   - `npm install -g` で導入済み: `npm install -g git+https://github.com/choco828/uai.git`
   - `git clone` + `npm link` で導入済み: クローン先フォルダで `git pull && npm install && npm run build`
2. 必要なら対象プロジェクトで `uai init` を再実行して `CLAUDE.md` / `AGENTS.md` のガイドを更新する（既存モックは維持される。本体パスが変わった場合のみ `.uai/launch.cjs` を消してから実行）。
3. 起動中の UAI サーバーがあれば停止し、`uai open` で再起動する。
