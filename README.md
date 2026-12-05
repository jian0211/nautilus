# Nautilus

**日本語** | [한국어 (Korean)](./README.ko.md)

**Nautilus** は、個人の成長探索を支援する AI エージェント **Sonar** と、1人の開発者が AI エージェントと高品質・低コストに協働するための **6段階 AI-Native 開発システム** を設計・実装したプロジェクトです。

---

## 背景と狙い (Why Nautilus)

- **押し付けない AI 探索体験**: 漠然とした目標に対して答えを断定せず、対話と根拠付き検索（Google Search Grounding）を通じて、ユーザー自身が気づきと方向性を選べる体験を目指しました。
- **AI 開発の構造的課題を仕組みで解決**: AI コーディングで起こりやすい「設計なしの実装」「テストのスキップや型チェック回避」「レビューの無限ループ」「ドキュメントの陳腐化」を、人の注意力ではなく自動ガードレールで防ぎます。
- **決定論的検証と LLM の分離**: コアドメインと開発システムの安全検証を LLM ランタイムから分離し、API コスト 0 円で再現可能なテスト（72件）と Fail-Closed CI を実現しています。

---

## システム全体像（6段階 AI-Native 開発フロー）

人間は **Gate 1（設計承認）** と **Gate 2（重要 PR 確認・マージ）** に集中し、タスク検証・隔離実装・チート検知・交差レビュー・週間点検は自動化しています。

```mermaid
flowchart LR
  S1["01 要件・設計<br/>独立レッドチーム監査"] -->|Gate 1: 人間 GO| S2["02 タスク管理<br/>Task Lint / Projects"]
  S2 --> S3["03 隔離実装<br/>Git Worktree / 実行証明"]
  S3 --> S4["04 Fail-Closed CI<br/>ローカルフック + 6ジョブ"]
  S4 --> S5["05 交差 AI レビュー<br/>Gemini + CodeRabbit"]
  S5 -->|Gate 2: 質問3件・人間マージ| S6["06 学習・還流<br/>1分カード / 週間点検"]
  S6 -.->|/learn ルール改善| S1
```

---

## 主な構成

### 1. Sonar MVP — 成長探索 AI エージェント
Google ADK と Gemini API を基盤に、個人の興味・課題の探索から構造化カード出力までを一貫して支援します。

- **対話フロー**: 文脈理解 → 知識・自己・課題の探索（根拠 URL 抽出） → 成長方向の選択 → `Exploration Card`（Markdown）生成
- **アーキテクチャ**: 状態遷移・根拠抽出・カード生成を ADK 非依存の純粋 TypeScript（`src/domain/`）に分離
- **評価駆動開発 (EDD)**: 単体テストによるシステム挙動検証と、構造化 AI Judge による 8 シナリオ行動評価を実施

### 2. 1人 AI-Native 開発システム（6段階 SDLC）
1. **01 要件・設計ゲート**: 4大標準の設計書（`docs/specs/`）と MADR 4.0 ADR（`docs/adr/`）を作成し、独立レッドチーム監査と人間承認後に実装開始
2. **02 GitHub タスク管理**: 150行目標の垂直スライスに分割し、`tasks:lint` と `--dry-run` 確認を経て GitHub Issues / Projects ボードへ冪等登録
3. **03 隔離実装・実行証明**: イシューごとの Git Worktree で実装し、テスト終了コードとログをまとめた実行証明（`proof:run`）を PR に添付
4. **04 Fail-Closed CI**: ローカル `pre-commit` フックと GitHub Actions の 6 ジョブ `ci-gate`（型・リント・テスト・設計・チート検知、`skipped` 不合格）で二重検証
5. **05 交差 AI PR レビュー**: 変更内容からリスクティアを自動判定し、Paid Gemini と CodeRabbit で交差レビュー（最大3ラウンド制限・Revert サーキットブレーカー・Blind Review 質問3件）
6. **06 学習・還流・メタ評価**: 1分理解カード・週間30分クイズ・ドキュメントリンク点検（`doc:garden`）・スキルトリガー回帰評価（`meta:eval`）を毎週自動実行

---

## 主な設計判断（Architecture Decision Records）

重要なトレードオフは MADR 4.0 形式で記録しています *(詳細設計書・ADR 原文は韓国語)*。

- [ADR-0001: ローカルフック・Biome v2・Fail-Closed CI の採用](./docs/adr/0001-safety-net-biome-and-githooks.md) — 最小依存とローカル/サーバー二重遮断
- [ADR-0002: GitHub Issues / Projects をタスク単一真実源 (SSOT) とする判断](./docs/adr/0002-github-issues-as-task-ssot.md) — Git ファイルとの状態乖離を排除
- [ADR-0003: PR レビューワークフロー分離と初期 Shadow Mode の導入](./docs/adr/0003-cross-ai-pr-review-and-shadow-mode.md) — 外部 API 障害から必須 CI を隔離し段階的に自動化
- [ADR-0004: コスト0円決定論的学習コア・週間 Issue ダイジェスト・動的トリガー回帰](./docs/adr/0004-learning-feedback-and-doc-gardening.md) — 最小権限で安定した週間点検を実現

---

## 技術スタック

- **言語 / ランタイム**: TypeScript 7 (`7.0.2`), Node.js (`v24 LTS`), `zod` (`4.6.7`), `node:test`
- **AI / エージェント**: Google ADK (`@google/adk 2.5.0`), Gemini API (`gemini-flash-latest`), Google Search Grounding
- **品質 / CI**: Biome (`2.6.10`), GitHub Actions (`ci-gate`, `pr-review`, `weekly-gardening`), GitHub CLI (`gh`), CodeRabbit
- **設計ドキュメント**: 詳細設計書 (`docs/specs/`) · ADR (`docs/adr/`) · エージェントガイド ([`AGENTS.md`](./AGENTS.md))

---

## クイックスタート

```bash
npm ci                     # 依存パッケージをインストール
npm run hooks:install      # ローカル pre-commit フックを有効化（初回のみ）
npm test                   # 単体・統合テストを実行（API キー不要）
npm run adk:web            # Sonar エージェントをローカル UI で起動（要 .env）
```

> 開発システム全体のコマンド一覧（`verify:design-gate`, `doc:garden`, `meta:eval`, `proof:run` など）は [`AGENTS.md`](./AGENTS.md) および `package.json` を参照してください。
