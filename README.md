# UAI

AI と一緒に UI を作るための、Windows 向けのローカルツールです。
UI の変更を HTML モックの上で試し、変更前と変更後を同期操作で見比べてから採用します。採用したデザインは、AI が実アプリ(Unity / Android / Web)へ移植します。

## 導入

```powershell
npm install
npm run build
npm link
```

フォルダ名に `&` が入っているので、このフォルダでは `npx` が使えません。`npm run` を使ってください。

## プロジェクトでの使い方

AI に「UAI を作って」と頼むと、AI が `uai init --target <移植先>` を実行します。移植先を判定し、モックと対応表を作るところまで AI が行います。
人が開くときは、プロジェクトにできた `uai.bat` を実行します。

| コマンド | 内容 |
|---|---|
| `uai init [--target unity-ugui\|unity-uitk\|compose\|web] [--agent claude\|codex\|generic]` | 初期設定 |
| `uai open [--no-browser]` | サーバーを起動してブラウザで開く |
| `uai copy-to-before` | 変更後の内容で変更前を置き換える |
| `uai copy-to-after` | 変更前の内容で変更後を置き換える（却下） |
| `uai verify` | モックの `data-uai-target` が実アプリに存在するかを検証する |
| `uai debug-values` | デバッグ用ミニウィンドウで調整した値を JSON で表示する |
| `uai mcp` | MCP サーバー(AI 用) |

## 画面でできること

- **比較**: 変更前と変更後の 2 画面。クリック、入力、スクロール、画面遷移が `data-uai-id` で同期される
- **アニメーション**: 0.05〜4 倍速、一時停止、コマ送り、シーク
- **端末プリセット**: Pixel 8、iPhone 15、ゲーム縦 / 横、デスクトップ
- **範囲指定**(R キー): 囲んだ要素を YAML にして、コメント付きの指示にする
- **バケツ**(B キー): 要素の色、またはデザイントークンを塗り替える。Shift で範囲を反転、スポイト付き
- **選択ツール(V)**: 窓やカードの中に入って要素を並べ替え、付け替え、4px グリッドでずらす。クリックではボタンを押さず、押すときは操作ツール(I)を使う
- **指示パネル**: 未対応 → 対応中 → 対応済み → 採用 / 却下。AI は人に「UAI の指示を反映して」と頼まれたら MCP で未対応の指示を取得する
- **評価**: 保存したシナリオを両方の画面で実行し、差分と問題(はみ出し、重なり、コントラスト、タップ領域)のレポートを出す。操作を記録してシナリオにすることもできる
- **採用 / 却下**: 採用すると、差分付きで移植待ちに積まれる

## AI が使う MCP ツール

| ツール | 用途 |
|---|---|
| `uai_open` / `uai_status` / `uai_copy_after_to_before` / `uai_copy_before_to_after` | 起動、状態の確認、両フォルダの同期操作 |
| `uai_get_instructions` / `uai_set_instruction_status` | 人の指示を受け取り、状態を更新する |
| `uai_list_scenarios` / `uai_save_scenario` / `uai_evaluate` / `uai_get_report` | 評価(段階 0: テキスト、段階 1: 切り抜き画像、段階 2: 全体の画像) |
| `uai_port_queue` / `uai_port_diff` / `uai_mark_ported` | 移植待ちの確認と完了の記録 |
| `uai_get_debug_values` | デバッグ用ミニウィンドウで調整した値を取得する |
| `uai_verify_mapping` / `uai_compare_real` | 対応表の検証と、実機(adb / 画像 / URL)のスクリーンショットとの比較 |

## 開発

```powershell
npm run build
npm test          # vitest(カバレッジ 80% 以上)
npm run test:e2e  # Playwright
```

仕様は `docs/SPEC.md` を参照してください。
