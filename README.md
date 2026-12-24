# Nautilus

**日本語** | [한국어 (Korean)](./README.ko.md)

**Nautilus** は、個人の成長探索を支援する AI エージェント群と、1人の開発者が AI と高品質・低コストに協働するための **AI-Native 開発システム** を設計・実装するプロジェクトです。

---

## 背景と狙い (Why Nautilus)

- **押し付けない AI 探索体験**: 漠然とした目標に対して答えを断定せず、対話と根拠付き検索（Google Search Grounding）を通じて、ユーザー自身が気づきと方向性を選べる体験を目指しています。
- **AI 開発の構造的課題を仕組みで解決**: AI コーディングで起こりやすい「設計なしの実装」「テスト回避・チート」「レビューの無限ループ」「ドキュメントの陳腐化」を、人の注意力ではなく自動ガードレールで防ぎます。
- **決定論的検証と LLM の分離**: コアドメインと安全検証を LLM ランタイムから分離し、API コスト 0 円で再現可能なテストと Fail-Closed CI を基盤にしています。

---

## 開発ライフサイクル（AI-Native 開発フロー）

人間は **Gate 1（設計承認）** と **Gate 2（重要 PR 判断・マージ）** に集中し、それ以外の検証・管理・振り返りサイクルは自動化しています。

```mermaid
flowchart LR
  S1["01 要件・設計<br/>独立レッドチーム監査"] -->|Gate 1: 人間承認| S2["02 タスク管理<br/>GitHub Issues / Board"]
  S2 --> S3["03 隔離実装<br/>Git Worktree / 実行証明"]
  S3 --> S4["04 Fail-Closed CI<br/>ローカルフック + 自動検証"]
  S4 --> S5["05 自動 AI PR レビュー<br/>リスク分類 / 安全停止"]
  S5 -->|Gate 2: 人間マージ| S6["06 学習・還流<br/>振り返り / 定期点検"]
  S6 -.->|ルール・文書改善| S1
```

---

## 主な構成

- **目標探索 AI エージェント（`goal_explorer`）**: 文脈理解・根拠付き探索・方向性選択・構造化サマリー出力を担うエージェント。状態遷移や根拠抽出などのコアロジックはエージェントフレームワーク非依存の純粋 TypeScript として分離し、評価駆動開発（EDD）で品質を検証します。
- **成長ナビゲーター（`wayfinder`、実験中）**: やりたいことの発見、目標の明確化、タスク分割、振り返りを一つのサイクルとしてつなぐローカル Web エージェント。API キーなしで Antigravity CLI（`agy`）を使って対話し、記録のルールは純粋 TypeScript とローカル MCP サーバーが守ります。`goal_explorer` を置き換える予定です。[実行方法](#wayfinder-の実行)
- **1人 AI-Native 開発システム**: 設計ゲート・タスク分割・隔離実装・Fail-Closed CI・自動 AI PR レビュー・学習および定期点検までを一貫したガードレールとして組み込んでいます。

---

## wayfinder の実行

1. [Antigravity CLI](https://antigravity.google/docs/cli/headless) をインストールし、`agy` を一度起動してログインします。
2. `~/.gemini/antigravity-cli/settings.json` で記録ツールを許可します。すでにファイルがある場合は `allow` に一行だけ追加します。ターミナルやファイルへのアクセスは許可しません。
   ```json
   { "permissions": { "allow": ["mcp(wayfinder/*)"] } }
   ```
3. `npm ci` の後に `npm run wayfinder` を実行し、`http://127.0.0.1:47613` を開きます。`agy` なしで画面だけ見る場合は `npm run wayfinder:mock` を使います。

**注意点**
- 対話と記録の要約は `agy` を通じて Google に送信され、Antigravity プランの利用枠を消費します。
- 記録は `outputs/voyages/` に保存され、コミットされません。画面の対話はブラウザ（localStorage）に残り、「새 대화（新しい対話）」を押すと消えます。確認済みの `about_me` の文は、次の返答を受け取るまで `~/.nautilus/wayfinder/session.json` にも残ります。`agy` は対話を `~/.gemini/antigravity-cli/` に別途保管し、本アプリはそれを削除しません。
- `agy` にグローバル登録した他の MCP サーバーのツールもエージェントから見えます。グローバルで許可済みのツールは実行される可能性があります。
- モデルは `WAYFINDER_MODEL`、ポートは `WAYFINDER_PORT` で変更できます。

---

## 技術スタック・ドキュメント（SSOT）

具体的なバージョン・スクリプト・設計判断は常に最新の単一ソース（SSOT）を参照する構成にしています。

- **コア技術**: TypeScript · Node.js · Google ADK · Gemini API (Google Search Grounding) · Zod · Biome · GitHub Actions
- **バージョン・コマンド一覧**: [`package.json`](./package.json)
- **開発ルール・ワークフロー**: [`AGENTS.md`](./AGENTS.md)
- **設計・意思決定ドキュメント**: [`docs/README.md`](./docs/README.md) *(原文は韓国語)*
- **実行結果サンプル**: [`examples/`](./examples)

---

> **Note**: 個人開発・ポートフォリオ用のリポジトリのため、外部からの Issue / PR は受け付けていません。
