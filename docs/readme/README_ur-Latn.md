<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Main loop mein insaan. Subagents aik hi shell par.**
DeepSeek Harness, Pi, Kimi Code aur OpenAI Codex ke liye minimal-loop subagents, sab aik shared TypeScript core par.

**94.4% pass rate · 83% kam input tokens · 58% kam cost**
<sub>Kimi K3.1 Pro par 36 asli subagent runs mein naapa gaya. <a href="#-benchmarks">Benchmarks dekhein ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-aik-line-mein-install-aur-start"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmarks"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · **Roman Urdu** · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** aap ke coding agent ke subagents ko aik shell, un ki apni memory par control, aur aik live usage meter deta hai. Aap ka main agent apne mamool ke tools, sawalaat aur approvals rakhta hai. Delegate kiye gaye subagents aik shared TypeScript core (`@subzero/core`) par baghair nigrani ke (unattended) chalte hain.

- **Main agent interactive rehta hai.** Aap ki mamool ki guftagu mein koi tabdeeli nahi aati.
- **Subagents ko aik hi tool milta hai.** `bash(command, timeout_s, description)`, jis mein timeouts model khud chunta hai.
- **Subagents apna context khud edit karte hain.** Har child agent shell commands ke zariye `transcript.json` ko prune karta hai.
- **Har turn par aik meter nazar aata hai.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Host ka sandbox on rehta hai.** DSH `ctx.shell` aur Codex Seatbelt/Landlock inherit hote hain.

> [!NOTE]
> Subzero frontier models ke saath sab se behtar kaam karta hai. Chhote models par, default `auto` policy aap ke host ke native subagent ko hi rakhti hai.

---

## 🚀 Aik line mein install aur start

Node.js `>=22.19.0` darkaar hai. Neeche apna coding agent chunein.

### DeepSeek Harness

**Desktop / Web app:** **Plugins → Add plugin** kholein, yeh URL paste karein, aur **Install** par click karein:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Ya aik line mein CLI se install karein:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Start:** DeepSeek Harness kholein (ya `dsh web` chalayein), aik **naya session** shuru karein, aur agent se kahein ke koi task `subagent_freehand` ko delegate kare.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Start:** `pi` chalayein. Us se kahein ke kisi task ke liye `subagent` istemal kare, aur subagent card expand karne ke liye TUI mein `Ctrl+O` dabayein.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Start:** `kimi` chalayein (ya khule hue session mein `/reload` karein). Apne environment mein `SUBZERO_API_KEY` (ya `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) set karein. Built-in `Agent` calls khud ba khud `mcp__subzero__delegate` ki taraf route ho jati hain.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Start:** `codex` chalayein, aik dafa `/hooks` kholein, aur Subzero ke `SessionStart` hook ko approve karein. Phir Codex se kahein ke `mcp__subzero__delegate` ke zariye koi task delegate kare. Aap ka project directory khud ba khud detect ho jata hai.

### Phir apne agent se kahein

```text
Fail hone wale tests theek karne ka kaam aik subagent ko delegate karo. Use test command do aur aik handoff report mangao jis mein badle gaye files ki list aur test output shamil ho.
```

---

## 🧠 Yeh kaise kaam karta hai

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Tool ka naam | Aap ko kya nazar aata hai |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Aakhri `[harness]` meter ke saath subagent ka natija |
| Pi | `subagent` | Live status, cost aur `Ctrl+O` tafseelat ke saath native TUI card |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` tool row (`Agent` calls reroute ki gayi hain) |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` ke andar native MCP call |

---

## 📊 Benchmarks

### 1. Asli metered runs (Kimi K3.1 Pro)

DeepSeek Harness `0.2.2-rc.5` ke andar `kth/kimi-k3.1-pro` (`reasoningEffort: high`) par 36 asli subagent runs: 6 coding/research tasks × 3 alternating rounds × 2 arms. Dono arms ko bilkul aik jaise (byte-identical) task prompts diye gaye. Raw data aur scripts [`bench/`](../../bench/README.md) mein mojood hain.

| Metric (har arm mein 18 runs) | Native `spawn` | Subzero | Tabdeeli |
| :--- | ---: | ---: | ---: |
| **Verifier pass rate** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 pass runs |
| **Average input tokens** (cache samet) | 122,563 | **21,144** | **-83%** (median -85%) |
| **Average output tokens** | 3,677 | **2,333** | **-37%** |
| **Har task ki average cost** (list prices) | $0.0956 | **$0.0400** | **-58%** |
| **Average wall time** | 175.7s | **86.6s** | **-51%** |
| **Har task par average model calls** | 9.3 | **3.6** | **-61%** |

| Task | Native pass | Subzero pass | Native in-tok | Subzero in-tok | Native cost | Subzero cost |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Static prefix overhead (baghair model calls ke)

Kisi bhi task ke text se pehle har turn par system prompt aur tool schemas ki cost aati hai. Is estimate ke liye zero model calls darkaar hain.

| Source | Har turn bheje gaye tools | Static prompt + schemas | Taqribi tokens |
| :--- | :---: | :---: | ---: |
| Native DSH subagent | 34 | Audit kiya gaya harness prefix ([source](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208 lafzon ka prompt (1,268 chars) + 752-char schema = **2,020 chars** | **~505** |

**Hadood (Limits).** Benchmark 1 mein 1 model aur 1 host par 6 self-contained tasks shamil hain (input-token range: native 24.7k se 263.5k tak, Subzero 1.4k se 96.7k tak). `ledger-report` ki 4 failures tab hui jab aik subagent ke chat summary mein proration behavior ka zikr tha jo us ke `REPORT.md` file mein shamil nahi tha; run shuru hone se pehle verifiers freeze kiye gaye the. Benchmark 2 ~4 chars/token ke hisaab se character-count ka aik estimate hai, tokenizer ki paimaish nahi.

---

## ❓ Aksar poochhe jane wale sawalaat (FAQ)

<details>
<summary><strong>Kya Subzero mere main agent ko badalta hai?</strong></summary>
Nahi. Aap ka main agent apne mojooda tools, prompts aur approval flow barqarar rakhta hai. Subzero sirf un tasks ko handle karta hai jo kisi subagent ko delegate kiye jate hain.
</details>

<details>
<summary><strong>Kya yeh chhote models ke saath kaam karta hai?</strong></summary>
Chhote models ko aksar structured guardrails ki zaroorat hoti hai. Default `auto` policy kam darje ke models ko wapas host ke native subagent ki taraf route karti hai. Aap `policy: { mode: "always" }` ke zariye ise override kar sakte hain.
</details>

<details>
<summary><strong>Transcripts kahan store hote hain?</strong></summary>
Har subagent host state directory ya system temp directory ke andar apni alag (isolated) directory mein likhta hai. Subzero aap ke repository mein kabhi session files nahi likhta, aur koi telemetry nahi bhejta.
</details>

<details>
<summary><strong>Kya main isay source se install kar sakta hoon?</strong></summary>
Ji haan. Repo clone karein, `pnpm install && pnpm -r build` chalayein, aur [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md), ya [`packages/codex`](../../packages/codex/README.md) mein di gayi har host ki guide follow karein.
</details>

---

## 📚 Links aur credits

- [Benchmark methodology aur raw results](../../bench/README.md)
- [Contributing guide](../../CONTRIBUTING.md) · [Changelog](../../CHANGELOG.md)
- Design inspiration: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- [@qybaihe](https://github.com/qybaihe) ke mazeed projects: [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Dost community: [LINUX DO](https://linux.do/)

## 📄 License

[MIT](../../LICENSE)

## Star history

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
