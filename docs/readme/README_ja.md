<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**人間はメインループに。サブエージェントは1つのシェルで。**
DeepSeek Harness、Pi、Kimi Code、OpenAI Codex 向けのミニマルループなサブエージェント。すべて1つの共有 TypeScript コアで動作します。

**94.4% 合格率 · 入力トークン 83% 削減 · コスト 58% 削減**
<sub>Kimi K3.1 Pro 上の 36 回の実際のサブエージェント実行で計測。<a href="#-ベンチマーク">ベンチマークを見る ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-ワンラインでインストールして起動"><img alt="対応ホスト" src="https://img.shields.io/badge/対応ホスト-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-ベンチマーク"><img alt="実測値" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_入力トークン-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="ライセンス" src="https://img.shields.io/badge/ライセンス-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · **日本語** · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** は、コーディングエージェントのサブエージェントに単一のシェル、自身のメモリ管理、およびリアルタイムの使用量メーターを提供します。メインエージェントは通常のツール、質問、承認フローをそのまま維持します。委任されたサブエージェントは、共有の TypeScript コア（`@subzero/core`）上で無人で実行されます。

- **メインエージェントは対話型のまま。** 通常の会話は何も変わりません。
- **サブエージェントのツールは1つだけ。** モデルがタイムアウトを選択する `bash(command, timeout_s, description)` です。
- **サブエージェントが自身のコンテキストを編集。** 各子エージェントはシェルコマンドで `transcript.json` を剪定します。
- **毎ターンにメーターを表示。** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`。
- **ホストのサンドボックスを維持。** DSH `ctx.shell` と Codex Seatbelt/Landlock を継承します。

> [!NOTE]
> Subzero はフロンティアモデルで最大の効果を発揮します。小規模なモデルでは、デフォルトの `auto` ポリシーによりホストのネイティブなサブエージェントがそのまま使用されます。

---

## 🚀 ワンラインでインストールして起動

Node.js `>=22.19.0` が必要です。以下から使用するコーディングエージェントを選択してください。

### DeepSeek Harness

**デスクトップ / Web アプリ：** **Plugins → Add plugin** を開き、この URL を貼り付けて **Install** をクリックします：

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**または CLI でワンラインインストール：**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**起動：** DeepSeek Harness を開き（または `dsh web` を実行し）、**新しいセッション**を開始して、エージェントに `subagent_freehand` へのタスク委任を依頼します。

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**起動：** `pi` を実行します。タスクに `subagent` を使うよう指示し、TUI で `Ctrl+O` を押すとサブエージェントカードを展開できます。

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**起動：** `kimi` を実行します（または開いているセッションで `/reload` を実行します）。環境変数に `SUBZERO_API_KEY`（または `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`）を設定してください。組み込みの `Agent` 呼び出しは自動的に `mcp__subzero__delegate` にルーティングされます。

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**起動：** `codex` を実行し、一度 `/hooks` を開いて Subzero の `SessionStart` フックを承認します。その後、Codex に `mcp__subzero__delegate` でタスクを委任するよう依頼してください。プロジェクトディレクトリは自動的に検出されます。

### 次にエージェントに依頼する

```text
失敗しているテストの修正をサブエージェントに委任してください。テストコマンドを渡し、変更したファイルとテスト出力を記載した引き継ぎを求めてください。
```

---

## 🧠 仕組み

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| ホスト | ツール名 | 表示される内容 |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | 最終的な `[harness]` メーター付きのサブエージェント結果 |
| Pi | `subagent` | ライブステータス、コスト、`Ctrl+O` の詳細を表示するネイティブ TUI カード |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` ツール行（`Agent` 呼び出しがリルートされます） |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` 内でのネイティブ MCP 呼び出し |

---

## 📊 ベンチマーク

### 1. 実測実行（Kimi K3.1 Pro）

DeepSeek Harness `0.2.2-rc.5` 内で `kth/kimi-k3.1-pro`（`reasoningEffort: high`）を使用した 36 回の実サブエージェント実行：6 つのコーディング/リサーチタスク × 3 回の交互ラウンド × 2 つの条件。両条件にはバイト単位で同一のタスクプロンプトが与えられました。生データとスクリプトは [`bench/`](../../bench/README.md) にあります。

| 指標（各条件 18 回） | ネイティブ `spawn` | Subzero | 変化 |
| :--- | ---: | ---: | ---: |
| **検証器の合格率** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 回合格 |
| **平均入力トークン**（キャッシュ含む） | 122,563 | **21,144** | **-83%**（中央値 -85%） |
| **平均出力トークン** | 3,677 | **2,333** | **-37%** |
| **タスクあたりの平均コスト**（定価） | $0.0956 | **$0.0400** | **-58%** |
| **平均実行時間** | 175.7s | **86.6s** | **-51%** |
| **タスクあたりの平均モデル呼び出し回数** | 9.3 | **3.6** | **-61%** |

| タスク | ネイティブ合格 | Subzero 合格 | ネイティブ入力トークン | Subzero 入力トークン | ネイティブコスト | Subzero コスト |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. 静的プレフィックスのオーバーヘッド（モデル呼び出しなし）

各ターンでは、タスクのテキストを処理する前にシステムプロンプトとツールスキーマのコストが発生します。この推定にはモデル呼び出しは一切不要です。

| 対象 | 各ターンで送信されるツール数 | 静的プロンプト + スキーマ | 概算トークン数 |
| :--- | :---: | :---: | ---: |
| ネイティブ DSH サブエージェント | 34 | 監査済み Harness プレフィックス（[出典](https://arxiv.org/abs/2612.02442)） | ~6,500 |
| **Subzero** | **1**（`bash`） | 208 語のプロンプト（1,268 文字）+ 752 文字のスキーマ = **2,020 文字** | **~505** |

**限界。** ベンチマーク 1 は 1 つのモデルと 1 つのホストにおける 6 つの自己完結型タスクを対象としています（入力トークン範囲：ネイティブ 24.7k から 263.5k、Subzero 1.4k から 96.7k）。`ledger-report` の 4 回の失敗は、サブエージェントのチャット要約が `REPORT.md` ファイルに記載し忘れた按分動作に言及した際に発生しました。検証器は実行前に固定されています。ベンチマーク 2 は約 4 文字/トークンとして算出した文字数ベースの推定であり、トークナイザーによる計測ではありません。

---

## ❓ よくある質問

<details>
<summary><strong>Subzero はメインエージェントを変更しますか？</strong></summary>
いいえ。メインエージェントは既存のツール、プロンプト、承認フローをそのまま維持します。Subzero が処理するのはサブエージェントに委任されたタスクだけです。
</details>

<details>
<summary><strong>小規模なモデルでも動作しますか？</strong></summary>
小規模なモデルは構造化されたガードレールを必要とすることが多いため、デフォルトの `auto` ポリシーでは下位層のモデルをホストのネイティブなサブエージェントに戻します。`policy: { mode: "always" }` でこれを上書きできます。
</details>

<details>
<summary><strong>トランスクリプトはどこに保存されますか？</strong></summary>
各サブエージェントは、ホストの状態ディレクトリまたはシステムの一時ディレクトリ配下にある自身の隔離されたディレクトリに書き込みます。Subzero がリポジトリにセッションファイルを書き込んだり、テレメトリを送信したりすることはありません。
</details>

<details>
<summary><strong>ソースからインストールすることもできますか？</strong></summary>
はい。リポジトリをクローンし、`pnpm install && pnpm -r build` を実行してから、[`packages/dsh`](../../packages/dsh/README.md)、[`packages/pi`](../../packages/pi/README.md)、[`packages/kimi`](../../packages/kimi/README.md)、または [`packages/codex`](../../packages/codex/README.md) のホスト別ガイドに従ってください。
</details>

---

## 📚 リンクとクレジット

- [ベンチマーク手法と生データ](../../bench/README.md)
- [コントリビューションガイド](../../CONTRIBUTING.md) · [変更履歴](../../CHANGELOG.md)
- 設計の着想：[*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)（Microsoft Research, MIT）
- [@qybaihe](https://github.com/qybaihe) のその他のプロジェクト：[BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- コミュニティパートナー：[LINUX DO](https://linux.do/)

## 📄 ライセンス

[MIT](../../LICENSE)

## Star 履歴

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
