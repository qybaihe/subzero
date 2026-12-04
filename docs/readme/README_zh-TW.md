<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**水面之上從容對話，水面之下零負擔執行。**
面向 DeepSeek Harness、Pi、Kimi Code 與 OpenAI Codex 的極簡單 Shell 子代理，基於同一套 TypeScript 核心。

**94.4% 通過率 · 輸入 Token 減少 83% · 成本降低 58%**
<sub>基於 Kimi K3.1 Pro、36 次真實子代理執行實測。<a href="#-基準測試">查看基準測試 ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-一行命令安裝並啟動"><img alt="支援宿主" src="https://img.shields.io/badge/支援宿主-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-基準測試"><img alt="實測數據" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_輸入Token-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="開源協議" src="https://img.shields.io/badge/開源協議-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · **繁體中文** · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** 在水面處將編碼代理一分為二。水面之上，主代理保留原有的全部工具、提問與審批；水面之下，被委派的子代理僅憑一個受沙箱約束的 Shell 無人值守執行，自主修剪 `transcript.json` 上下文，並在每輪回報 `[harness]` 即時用量，全部驅動自同一套 TypeScript 核心（`@subzero/core`）。

- **主代理保持互動。** 你的日常對話方式不會發生任何改變。
- **子代理只有一個工具。** `bash(command, timeout_s, description)`，逾時時間由模型自行決定。
- **子代理自行編輯上下文。** 每個子代理透過 Shell 命令修剪自己的 `transcript.json`。
- **每輪顯示計量表。** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`。
- **保留宿主沙箱。** 自動繼承 DSH `ctx.shell` 與 Codex Seatbelt/Landlock。

> [!NOTE]
> Subzero 搭配前沿模型時效果最佳。對於較小的模型，預設的 `auto` 策略會保留宿主原生的子代理。

---

## 🚀 一行命令安裝並啟動

需要 Node.js `>=22.19.0`。請在下方選擇你的編碼代理。

### DeepSeek Harness

**桌面版 / Web 應用程式：** 開啟 **Plugins → Add plugin**，貼上以下 URL，然後點擊 **Install**：

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**或者透過 CLI 一行命令安裝：**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**啟動：** 開啟 DeepSeek Harness（或執行 `dsh web`），開啟一個**新工作階段**，讓代理將任務委派給 `subagent_freehand`。

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**啟動：** 執行 `pi`。讓它使用 `subagent` 處理任務，並在 TUI 中按下 `Ctrl+O` 展開子代理卡片。

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**啟動：** 執行 `kimi`（或在已開啟的工作階段中輸入 `/reload`）。在環境變數中設定 `SUBZERO_API_KEY`（或 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`）。內建的 `Agent` 呼叫會自動路由至 `mcp__subzero__delegate`。

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**啟動：** 執行 `codex`，開啟一次 `/hooks`，核准 Subzero 的 `SessionStart` 鉤子。接著讓 Codex 使用 `mcp__subzero__delegate` 委派任務。系統會自動偵測你的專案目錄。

### 接著向你的代理下達指令

```text
把修復失敗測試的任務委派給一個子代理。把測試命令交給它，並要求它在交接結果中列出修改過的檔案和測試輸出。
```

---

## 🧠 運作原理

Subzero 在水面處將人機互動與無人值守執行清晰分開。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

### 核心設計原理

1. **水面分界。** 主代理需要豐富的工具、確認對話方塊與計畫流程，因為螢幕前有你在即時引導；而被委派的子代理拿到的是邊界明確的任務說明並無人值守執行，此時人類互動鷹架只會變成多餘的輪次與 Token 開銷。
2. **單一可組合工具（`bash`）。** 用單一的 `bash(command, timeout_s, description)` 取代 30 多個細粒度工具，可將每輪靜態前綴從約 6,500 Token 壓縮到約 505 Token，同時讓前沿模型在一輪內合併檢查、修改與測試，並按需指定 1 至 86,400 秒的命令逾時。
3. **模型自主編輯工作記憶。** 摒棄容易遺失細節的閾值壓縮器，每個子代理獨佔一份隔離的 `transcript.json`，可在子任務邊界主動裁剪冗長的建置日誌。無效 JSON 或斷裂的工具呼叫配對會在本地攔截，HTTP 400 錯誤則自動回滾至上一次被接受的快照。
4. **即時成本感知與能力路由。** 每輪附加 `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`，讓模型直接看見上下文膨脹並決定何時修剪。較小的模型依然需要結構化護欄，因此預設 `auto` 策略會自動將其路由回宿主原生的子代理。

| 宿主 | 工具名稱 | 你將看到 |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | 附帶最終 `[harness]` 計量表的子代理結果 |
| Pi | `subagent` | 原生 TUI 卡片，即時顯示狀態、成本及 `Ctrl+O` 詳情 |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` 工具列（`Agent` 呼叫已重新路由） |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` 內的原生 MCP 呼叫 |

---

## 📊 基準測試

### 1. 真實計量執行（Kimi K3.1 Pro）

在 DeepSeek Harness `0.2.2-rc.5` 內基於 `kth/kimi-k3.1-pro`（`reasoningEffort: high`）進行了 36 次真實子代理執行：6 個編碼/研究任務 × 3 輪交替測試 × 2 個方案組。兩組收到的任務提示詞逐位元組完全相同。原始資料與腳本位於 [`bench/`](../../bench/README.md)。

| 指標（每組 18 次執行） | 原生 `spawn` | Subzero | 變化 |
| :--- | ---: | ---: | ---: |
| **驗證器通過率** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 次執行通過 |
| **平均輸入 Token**（含快取） | 122,563 | **21,144** | **-83%**（中位數 -85%） |
| **平均輸出 Token** | 3,677 | **2,333** | **-37%** |
| **每任務平均成本**（按牌告價） | $0.0956 | **$0.0400** | **-58%** |
| **平均實際耗時** | 175.7s | **86.6s** | **-51%** |
| **每任務平均模型呼叫次數** | 9.3 | **3.6** | **-61%** |

| 任務 | 原生通過 | Subzero 通過 | 原生輸入 Token | Subzero 輸入 Token | 原生成本 | Subzero 成本 |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. 靜態前綴開銷（無模型呼叫）

每一輪在處理任何任務文字之前，都要先承擔系統提示詞與工具 Schema 的 Token 開銷。這項估算不需要任何模型呼叫。

| 來源 | 每輪發送的工具數 | 靜態提示詞 + Schema | 約計 Token |
| :--- | :---: | :---: | ---: |
| DSH 原生子代理 | 34 | 經稽核的 Harness 前綴（[來源](https://arxiv.org/abs/2612.02442)） | ~6,500 |
| **Subzero** | **1**（`bash`） | 208 詞提示詞（1,268 字元）+ 752 字元 Schema = **2,020 字元** | **~505** |

**局限性。** 基準測試 1 涵蓋了 1 個模型與 1 個宿主上的 6 個自包含任務（輸入 Token 範圍：原生 24.7k 至 263.5k，Subzero 1.4k 至 96.7k）。`ledger-report` 的 4 次失敗是因為子代理在聊天摘要中提到了按比例計費的行為，但 `REPORT.md` 檔案中遺漏了這一點；驗證器在執行前已凍結。基準測試 2 是按約 4 字元/Token 進行的字元數估算，並非分詞器實測值。

---

## 🔬 基於 FreeHand 研究

Subzero 的極簡子代理迴圈建立在微軟研究院 **FreeHand** 的研究成果之上。

- **論文：** [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)（`arXiv:2612.02442`）
- **官方儲存庫：** [`microsoft/FreeHand`](https://github.com/microsoft/FreeHand)（MIT 開源協議）

在 FreeHand 橫跨 5 大基準、3 個前沿模型家族的評測中，將指令式提示詞、細粒度工具集與自動摘要器精簡為約 200 詞的描述性提示詞、可自訂逾時的 Shell、可編輯上下文以及用量計量表後，前沿模型平均準確率提升 **+5.1 pp**，成本降低 **49%**；而在較小的模型上則出現反轉，第一方鷹架得分更高。

Subzero 將這一發現工程化為面向現有編碼代理的多宿主 TypeScript 子代理核心（`@subzero/core`）。

| 對比維度 | [microsoft/FreeHand](https://github.com/microsoft/FreeHand) | Subzero |
| :--- | :--- | :--- |
| **定位** | 獨立的單代理研究型 Harness（Python） | 面向多宿主的 TypeScript 子代理引擎（`@subzero/core`） |
| **對主代理的影響** | 取代整個互動式主迴圈 | 保持宿主主代理原封不動，僅接管委派子代理 |
| **上下文狀態** | 單一本地上下文檔案 | 按子代理隔離的 `transcript.json`，支援快照回滾 |
| **執行邊界** | 無沙箱的本地 Shell | 繼承宿主沙箱（DSH `ctx.shell`、Codex Seatbelt/Landlock） |
| **較小模型處理** | 所有模型共用同一迴圈 | 預設 `auto` 策略將低階模型路由回宿主原生子代理 |

---

## ❓ 常見問題

<details>
<summary><strong>Subzero 會改變我的主代理嗎？</strong></summary>
不會。你的主代理保留原有的工具、提示詞與審批流程。Subzero 只處理委派給子代理的任務。
</details>

<details>
<summary><strong>它適用於較小的模型嗎？</strong></summary>
較小的模型通常需要結構化的護欄。預設的 `auto` 策略會將低階模型路由回宿主原生的子代理。你可以透過 `policy: { mode: "always" }` 覆寫此行為。
</details>

<details>
<summary><strong>對話記錄儲存在哪裡？</strong></summary>
每個子代理都會寫入宿主狀態目錄或系統暫存目錄下自己獨立的隔離目錄。Subzero 絕不會將工作階段檔案寫入你的程式碼儲存庫，也不會傳送任何遙測資料。
</details>

<details>
<summary><strong>我可以從原始碼安裝嗎？</strong></summary>
可以。複製儲存庫，執行 `pnpm install && pnpm -r build`，然後參考 [`packages/dsh`](../../packages/dsh/README.md)、[`packages/pi`](../../packages/pi/README.md)、[`packages/kimi`](../../packages/kimi/README.md) 或 [`packages/codex`](../../packages/codex/README.md) 中對應宿主的指南。
</details>

---

## 📚 連結與致謝

- [基準測試方法與原始結果](../../bench/README.md)
- [貢獻指南](../../CONTRIBUTING.md) · [更新日誌](../../CHANGELOG.md)
- 研究基礎：[microsoft/FreeHand](https://github.com/microsoft/FreeHand) · [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442)
- [@qybaihe](https://github.com/qybaihe) 的更多專案：[BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- 友情社群：[LINUX DO](https://linux.do/)

## 📄 開源協議

[MIT](../../LICENSE)

## Star 歷史

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
