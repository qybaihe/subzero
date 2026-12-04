<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**പ്രധാന ലൂപ്പിൽ മനുഷ്യൻ. ഒരൊറ്റ ഷെല്ലിൽ സബ്-ഏജന്റുകൾ.**
DeepSeek Harness, Pi, Kimi Code, OpenAI Codex എന്നിവയ്‌ക്കുള്ള മിനിമൽ-ലൂപ്പ് സബ്-ഏജന്റുകൾ; എല്ലാം ഒരൊറ്റ പങ്കിട്ട TypeScript കോറിൽ.

**94.4% പാസ് റേറ്റ് · 83% കുറവ് ഇൻപുട്ട് ടോക്കണുകൾ · 58% കുറവ് ചിലവ്**
<sub>36 യഥാർത്ഥ സബ്-ഏജന്റ് റണ്ണുകളിൽ Kimi K3.1 Pro-യിൽ അളന്നത്. <a href="#-ബെഞ്ച്മാർക്കുകൾ">ബെഞ്ച്മാർക്കുകൾ കാണുക ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-ഒറ്റ-ലൈൻ-ഇൻസ്റ്റാളേഷനും-സ്റ്റാർട്ടപ്പും"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-ബെഞ്ച്മാർക്കുകൾ"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · **മലയാളം** · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

നിങ്ങളുടെ കോഡിംഗ് ഏജന്റിന്റെ സബ്-ഏജന്റുകൾക്ക് **Subzero** ഒരു സിംഗിൾ ഷെൽ, അവരുടെ സ്വന്തം മെമ്മറിയുടെ നിയന്ത്രണം, തത്സമയ ഉപയോഗ മീറ്റർ (live usage meter) എന്നിവ നൽകുന്നു. നിങ്ങളുടെ പ്രധാന ഏജന്റിന്റെ സാധാരണ ടൂളുകൾക്കും ചോദ്യങ്ങൾക്കും അനുമതികൾക്കും (approvals) മാറ്റമില്ല. ചുമതലപ്പെടുത്തിയ സബ്-ഏജന്റുകൾ ഒരു പങ്കിട്ട TypeScript കോറിൽ (`@subzero/core`) മേൽനോട്ടമില്ലാതെ പ്രവർത്തിക്കുന്നു.

- **പ്രധാന ഏജന്റ് ഇന്ററാക്ടീവ് ആയി തുടരുന്നു.** നിങ്ങളുടെ സാധാരണ സംഭാഷണത്തിൽ ഒരു മാറ്റവുമില്ല.
- **സബ്-ഏജന്റുകൾക്ക് ഒരു ടൂൾ മാത്രം ലഭിക്കുന്നു.** മോഡൽ തിരഞ്ഞെടുക്കുന്ന ടൈംഔട്ടുകളോടെ `bash(command, timeout_s, description)`.
- **സബ്-ഏജന്റുകൾ സ്വന്തം കോൺടെക്സ്റ്റ് എഡിറ്റ് ചെയ്യുന്നു.** ഓരോ ചൈൽഡ് ഏജന്റും ഷെൽ കമാൻഡുകൾ ഉപയോഗിച്ച് `transcript.json` കുറയ്ക്കുന്നു (prune ചെയ്യുന്നു).
- **ഓരോ ടേണിലും ഒരു മീറ്റർ കാണിക്കുന്നു.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **ഹോസ്റ്റ് സാൻഡ്ബോക്സ് ഓൺ ആയി തുടരുന്നു.** DSH `ctx.shell`, Codex Seatbelt/Landlock എന്നിവ പിന്തുടരുന്നു (inherit ചെയ്യുന്നു).

> [!NOTE]
> ഫ്രണ്ടിയർ മോഡലുകളിൽ ആണ് Subzero ഏറ്റവും മികച്ച രീതിയിൽ പ്രവർത്തിക്കുന്നത്. ചെറിയ മോഡലുകളിൽ, സ്ഥിരസ്ഥിതി `auto` പോളിസി നിങ്ങളുടെ ഹോസ്റ്റിന്റെ നേറ്റീവ് സബ്-ഏജന്റ് തന്നെ നിലനിർത്തുന്നു.

---

## 🚀 ഒറ്റ ലൈൻ ഇൻസ്റ്റാളേഷനും സ്റ്റാർട്ടപ്പും

Node.js `>=22.19.0` ആവശ്യമാണ്. താഴെ നിന്ന് നിങ്ങളുടെ കോഡിംഗ് ഏജന്റ് തിരഞ്ഞെടുക്കുക.

### DeepSeek Harness

**ഡെസ്ക്ടോപ്പ് / വെബ് ആപ്പ്:** **Plugins → Add plugin** തുറക്കുക, ഈ URL പേസ്റ്റ് ചെയ്യുക, എന്നിട്ട് **Install** ക്ലിക്ക് ചെയ്യുക:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**അല്ലെങ്കിൽ ഒറ്റ ലൈൻ CLI ഇൻസ്റ്റാളേഷൻ:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**തുടങ്ങാൻ:** DeepSeek Harness തുറക്കുക (അല്ലെങ്കിൽ `dsh web` റൺ ചെയ്യുക), ഒരു **പുതിയ സെഷൻ** ആരംഭിക്കുക, ഒരു ടാസ്ക് `subagent_freehand`-ന് ഏൽപ്പിക്കാൻ (delegate ചെയ്യാൻ) ഏജന്റിനോട് ആവശ്യപ്പെടുക.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**തുടങ്ങാൻ:** `pi` റൺ ചെയ്യുക. ഒരു ടാസ്കിനായി `subagent` ഉപയോഗിക്കാൻ അതിനോട് ആവശ്യപ്പെടുക, സബ്-ഏജന്റ് കാർഡ് വലുതാക്കാൻ TUI-യിൽ `Ctrl+O` അമർത്തുക.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**തുടങ്ങാൻ:** `kimi` റൺ ചെയ്യുക (അല്ലെങ്കിൽ തുറന്നിരിക്കുന്ന സെഷനിൽ `/reload` നൽകുക). നിങ്ങളുടെ എൻവയോൺമെന്റിൽ `SUBZERO_API_KEY` (അല്ലെങ്കിൽ `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) സജ്ജമാക്കുക. ബിൽറ്റ്-ഇൻ `Agent` കോളുകൾ യാന്ത്രികമായി `mcp__subzero__delegate`-ലേക്ക് റൂട്ട് ചെയ്യപ്പെടുന്നു.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**തുടങ്ങാൻ:** `codex` റൺ ചെയ്യുക, `/hooks` ഒരു തവണ തുറക്കുക, Subzero-യുടെ `SessionStart` ഹുക്ക് അംഗീകരിക്കുക. ശേഷം `mcp__subzero__delegate` ഉപയോഗിച്ച് ഒരു ടാസ്ക് ഏൽപ്പിക്കാൻ Codex-നോട് ആവശ്യപ്പെടുക. നിങ്ങളുടെ പ്രോജക്ട് ഡയറക്ടറി യാന്ത്രികമായി കണ്ടെത്തപ്പെടും.

### ശേഷം നിങ്ങളുടെ ഏജന്റിനോട് ആവശ്യപ്പെടുക

```text
പരാജയപ്പെട്ട ടെസ്റ്റുകൾ ശരിയാക്കുന്ന ജോലി ഒരു സബ്-ഏജന്റിനെ ഏൽപ്പിക്കുക. ടെസ്റ്റ് കമാൻഡ് നൽകുക, മാറ്റം വരുത്തിയ ഫയലുകളുടെ പട്ടികയും ടെസ്റ്റ് ഔട്ട്പുട്ടും ഉൾപ്പെടുന്ന ഒരു ഹാൻഡ്-ഓഫ് റിപ്പോർട്ട് തരാൻ ആവശ്യപ്പെടുക.
```

---

## 🧠 എങ്ങനെ പ്രവർത്തിക്കുന്നു

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| ഹോസ്റ്റ് | ടൂളിന്റെ പേര് | നിങ്ങൾക്ക് കാണാൻ കഴിയുന്നത് |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | അവസാന `[harness]` മീറ്ററോടുകൂടിയ സബ്-ഏജന്റ് ഫലം |
| Pi | `subagent` | തത്സമയ സ്റ്റാറ്റസ്, ചെലവ്, `Ctrl+O` വിശദാംശങ്ങൾ എന്നിവയുള്ള നേറ്റീവ് TUI കാർഡ് |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` ടൂൾ വരി (`Agent` കോളുകൾ റീറൂട്ട് ചെയ്തത്) |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox`-ിനുള്ളിലെ നേറ്റീവ് MCP കോൾ |

---

## 📊 ബെഞ്ച്മാർക്കുകൾ

### 1. യഥാർത്ഥ അളക്കപ്പെട്ട റണ്ണുകൾ (Kimi K3.1 Pro)

DeepSeek Harness `0.2.2-rc.5`-നുള്ളിൽ `kth/kimi-k3.1-pro` (`reasoningEffort: high`)-ൽ നടത്തിയ 36 യഥാർത്ഥ സബ്-ഏജന്റ് റണ്ണുകൾ: 6 കോഡിംഗ്/ഗവേഷണ ടാസ്കുകൾ × 3 മാറിമാറി വരുന്ന റൗണ്ടുകൾ × 2 ഗ്രൂപ്പുകൾ. രണ്ട് ഗ്രൂപ്പുകൾക്കും ബൈറ്റ്-ടു-ബൈറ്റ് സമാനമായ ടാസ്ക് പ്രോംപ്റ്റുകൾ ലഭിച്ചു. അസംസ്കൃത ഡാറ്റയും സ്ക്രിപ്റ്റുകളും [`bench/`](../../bench/README.md)-ൽ ലഭ്യമാണ്.

| മെട്രിക് (ഓരോ ഗ്രൂപ്പിലും 18 റണ്ണുകൾ) | നേറ്റീവ് `spawn` | Subzero | മാറ്റം |
| :--- | ---: | ---: | ---: |
| **വെരിഫയർ പാസ് നിരക്ക്** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 പാസായ റണ്ണുകൾ |
| **ശരാശരി ഇൻപുട്ട് ടോക്കണുകൾ** (കാഷ് ഉൾപ്പെടെ) | 122,563 | **21,144** | **-83%** (മീഡിയൻ -85%) |
| **ശരാശരി ഔട്ട്പുട്ട് ടോക്കണുകൾ** | 3,677 | **2,333** | **-37%** |
| **ഓരോ ടാസ്കിനും ശരാശരി ചെലവ്** (ലിസ്റ്റ് വിലകൾ) | $0.0956 | **$0.0400** | **-58%** |
| **ശരാശരി പ്രവർത്തന സമയം** | 175.7s | **86.6s** | **-51%** |
| **ഓരോ ടാസ്കിനും ശരാശരി മോഡൽ കോളുകൾ** | 9.3 | **3.6** | **-61%** |

| ടാസ്ക് | നേറ്റീവ് പാസ് | Subzero പാസ് | നേറ്റീവ് in-tok | Subzero in-tok | നേറ്റീവ് ചെലവ് | Subzero ചെലവ് |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. സ്റ്റാറ്റിക് പ്രിഫിക്സ് ഓവർഹെഡ് (മോഡൽ കോളുകളില്ലാതെ)

ഏതെങ്കിലും ടാസ്ക് ടെക്സ്റ്റിന് മുമ്പായി ഓരോ ടേണിലും സിസ്റ്റം പ്രോംപ്റ്റിനും ടൂൾ സ്കീമകൾക്കും ചെലവ് വരുന്നു. ഈ കണക്കുകൂട്ടലിന് ഒരു മോഡൽ കോളും ആവശ്യമില്ല.

| ഉറവിടം | ഓരോ ടേണിലും അയക്കുന്ന ടൂളുകൾ | സ്റ്റാറ്റിക് പ്രോംപ്റ്റ് + സ്കീമകൾ | ഏകദേശ ടോക്കണുകൾ |
| :--- | :---: | :---: | ---: |
| നേറ്റീവ് DSH സബ്-ഏജന്റ് | 34 | ഓഡിറ്റ് ചെയ്ത ഹാർനസ്സ് പ്രിഫിക്സ് ([ഉറവിടം](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208 വാക്കുകളുടെ പ്രോംപ്റ്റ് (1,268 അക്ഷരങ്ങൾ) + 752 അക്ഷരങ്ങളുടെ സ്കീമ = **2,020 അക്ഷരങ്ങൾ** | **~505** |

**പരിധികൾ.** ബെഞ്ച്മാർക്ക് 1 1 മോഡലിലും 1 ഹോസ്റ്റിലും ഉള്ള 6 സ്വയം-പര്യാപ്ത ടാസ്കുകളെ ഉൾക്കൊള്ളുന്നു (ഇൻപുട്ട് ടോക്കൺ പരിധി: നേറ്റീവ് 24.7k മുതൽ 263.5k വരെ, Subzero 1.4k മുതൽ 96.7k വരെ). ഒരു സബ്-ഏജന്റിന്റെ ചാറ്റ് സംഗ്രഹം, അതിന്റെ `REPORT.md` ഫയലിൽ ഉൾപ്പെടുത്താതിരുന്ന proration സ്വഭാവത്തെക്കുറിച്ച് പരാമർശിച്ചപ്പോഴാണ് `ledger-report`-ലെ 4 പരാജയങ്ങൾ സംഭവിച്ചത്; റൺ ആരംഭിക്കുന്നതിന് മുമ്പ് വെരിഫയറുകൾ ഫ്രീസ് ചെയ്തിരുന്നു. ബെഞ്ച്മാർക്ക് 2 ~4 അക്ഷരങ്ങൾ/ടോക്കൺ എന്ന കണക്കിലെ അക്ഷരങ്ങളുടെ എണ്ണം അടിസ്ഥാനമാക്കിയുള്ള ഒരു കണക്കുകൂട്ടലാണ്, ടോക്കനൈസർ അളവല്ല.

---

## ❓ പതിവ് ചോദ്യങ്ങൾ (FAQ)

<details>
<summary><strong>Subzero എന്റെ പ്രധാന ഏജന്റിൽ മാറ്റം വരുത്തുമോ?</strong></summary>
ഇല്ല. നിങ്ങളുടെ പ്രധാന ഏജന്റിന്റെ നിലവിലുള്ള ടൂളുകൾ, പ്രോംപ്റ്റുകൾ, അംഗീകാര രീതികൾ (approval flow) എന്നിവ അതേപടി നിലനിൽക്കും. ഒരു സബ്-ഏജന്റിനെ ഏൽപ്പിച്ച ടാസ്കുകൾ മാത്രമാണ് Subzero കൈകാര്യം ചെയ്യുന്നത്.
</details>

<details>
<summary><strong>ഇത് ചെറിയ മോഡലുകളിൽ പ്രവർത്തിക്കുമോ?</strong></summary>
ചെറിയ മോഡലുകൾക്ക് പലപ്പോഴും കൃത്യമായ ഗാർഡ് റെയിലുകൾ (structured guardrails) ആവശ്യമാണ്. സ്ഥിരസ്ഥിതി `auto` പോളിസി താഴ്ന്ന നിലവാരമുള്ള മോഡലുകളെ വീണ്ടും ഹോസ്റ്റിന്റെ നേറ്റീവ് സബ്-ഏജന്റിലേക്ക് റൂട്ട് ചെയ്യുന്നു. `policy: { mode: "always" }` ഉപയോഗിച്ച് നിങ്ങൾക്ക് ഇത് മാറ്റാം.
</details>

<details>
<summary><strong>ട്രാൻസ്ക്രിപ്റ്റുകൾ എവിടെ സൂക്ഷിക്കുന്നു?</strong></summary>
ഓരോ സബ്-ഏജന്റും ഹോസ്റ്റ് സ്റ്റേറ്റ് ഡയറക്ടറിക്കോ സിസ്റ്റം ടെമ്പ് ഡയറക്ടറിക്കോ കീഴിലുള്ള സ്വന്തം ഐസൊലേറ്റഡ് ഡയറക്ടറിയിൽ ആണ് എഴുതുന്നത്. നിങ്ങളുടെ റെപ്പോസിറ്ററിയിൽ Subzero ഒരിക്കലും സെഷൻ ഫയലുകൾ എഴുതുന്നില്ല, കൂടാതെ യാതൊരു ടെലിമെട്രിയും അയക്കുന്നില്ല.
</details>

<details>
<summary><strong>പകരം സോഴ്‌സ് കോഡിൽ നിന്ന് ഇൻസ്റ്റാൾ ചെയ്യാമോ?</strong></summary>
അതെ. റെപ്പോ ക്ലോൺ ചെയ്യുക, `pnpm install && pnpm -r build` റൺ ചെയ്യുക, എന്നിട്ട് [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md), അല്ലെങ്കിൽ [`packages/codex`](../../packages/codex/README.md) എന്നിവയിലെ ഹോസ്റ്റ്-അടിസ്ഥാനത്തിലുള്ള ഗൈഡ് പിന്തുടരുക.
</details>

---

## 📚 ലിങ്കുകളും ക്രെഡിറ്റുകളും

- [ബെഞ്ച്മാർക്ക് രീതിശാസ്ത്രവും അസംസ്കൃത ഫലങ്ങളും](../../bench/README.md)
- [സംഭാവന ചെയ്യാനുള്ള ഗൈഡ്](../../CONTRIBUTING.md) · [ചേഞ്ച്ലോഗ്](../../CHANGELOG.md)
- ഡിസൈൻ പ്രചോദനം: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- [@qybaihe](https://github.com/qybaihe)-ന്റെ മറ്റ് പ്രോജക്ടുകൾ: [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- കമ്മ്യൂണിറ്റി പങ്കാളി: [LINUX DO](https://linux.do/)

## 📄 ലൈസൻസ്

[MIT](../../LICENSE)

## സ്റ്റാർ ഹിസ്റ്ററി

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
