# AGENTS.md

## 別プロジェクトに UAI を導入したい場合（AI エージェント向け）

ユーザーからこのリポジトリの URL を渡され、対象プロジェクトへの UAI 導入を依頼された場合は、**[docs/AI_SETUP.md](docs/AI_SETUP.md)** を読み、Step 1〜Step 7 を順番に実行してください。

導入後の日々の運用手順（モック修正の反映・案くらべ・実アプリへの移植）は **[skills/uai/SKILL.md](skills/uai/SKILL.md)** にまとまっています。

---

## UAI 本体（このリポジトリ自体）を開発・改修する場合

- 仕様書: [docs/SPEC.md](docs/SPEC.md)
- ビルド・テスト:
  ```bash
  npm run build
  npm test          # Vitest（ユニットテスト + カバレッジ）
  npm run test:e2e  # Playwright E2E
  ```
- サーバーは `127.0.0.1` のみで待ち受け、DNS リバインディング・CSRF 対策（`src/server/guard.ts`）を維持すること。
- ブラウザ起動・CLI 出力などは Windows / macOS / Linux のクロスプラットフォーム動作を壊さないこと。
