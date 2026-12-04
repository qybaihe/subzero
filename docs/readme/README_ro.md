<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Omul în bucla principală. Subagenți pe un singur shell.**
Subagenți cu buclă minimă pentru DeepSeek Harness, Pi, Kimi Code și OpenAI Codex, toți pe un singur nucleu TypeScript partajat.

**94.4% rată de reușită · 83% mai puține token-uri de intrare · 58% cost mai mic**
<sub>Măsurat pe Kimi K3.1 Pro în 36 de rulări reale de subagenți. <a href="#-benchmark-uri">Vezi benchmark-urile ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-instalare-dintr-o-singură-linie-și-pornire"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmark-uri"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · **Română**

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** le oferă subagenților agentului tău de codare un singur shell, control asupra propriei memorii și un contor de utilizare în timp real. Agentul tău principal își păstrează instrumentele, întrebările și aprobările obișnuite. Subagenții cărora le deleghi sarcini rulează nesupravegheați pe un singur nucleu TypeScript partajat (`@subzero/core`).

- **Agentul principal rămâne interactiv.** Nimic nu se schimbă în conversația ta obișnuite.
- **Subagenții primesc un singur instrument.** `bash(command, timeout_s, description)` cu timpi de expirare (timeout) aleși de model.
- **Subagenții își editează propriul context.** Fiecare subagent copil curăță `transcript.json` folosind comenzi shell.
- **Fiecare tură afișează un contor.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Sandbox-ul gazdei rămâne activ.** DSH `ctx.shell` și Codex Seatbelt/Landlock sunt moștenite.

> [!NOTE]
> Subzero funcționează cel mai bine cu modelele de frontieră (frontier). La modelele mai mici, politica implicită `auto` păstrează subagentul nativ al gazdei tale.

---

## 🚀 Instalare dintr-o singură linie și pornire

Necesită Node.js `>=22.19.0`. Alege mai jos agentul tău de codare.

### DeepSeek Harness

**Aplicația Desktop / Web:** deschide **Plugins → Add plugin**, lipește acest URL și apasă pe **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Sau instalează din CLI cu o singură linie:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Pornire:** deschide DeepSeek Harness (sau rulează `dsh web`), pornește o **sesiune nouă** și cere-i agentului să delege o sarcină către `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Pornire:** rulează `pi`. Cere-i să folosească `subagent` pentru o sarcină și apasă `Ctrl+O` în TUI pentru a extinde cardul subagentului.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Pornire:** rulează `kimi` (sau `/reload` într-o sesiune deschisă). Setează `SUBZERO_API_KEY` (sau `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) în mediul tău. Apelurile integrate `Agent` sunt direcționate automat către `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Pornire:** rulează `codex`, deschide `/hooks` o dată și aprobă hook-ul `SessionStart` al Subzero. Apoi cere-i lui Codex să delege o sarcină cu `mcp__subzero__delegate`. Directorul proiectului tău este detectat automat.

### Apoi cere-i agentului tău

```text
Deleagă repararea testelor care eșuează unui subagent. Dă-i comanda de rulare a testelor și cere un raport de predare care să listeze fișierele modificate și rezultatul testelor.
```

---

## 🧠 Cum funcționează

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Gazdă | Numele instrumentului | Ce vezi |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Rezultatul subagentului cu contorul `[harness]` final |
| Pi | `subagent` | Card TUI nativ cu stare live, cost și detalii prin `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Rândul instrumentului `subzero: delegate` (apeluri `Agent` redirecționate) |
| OpenAI Codex | `mcp__subzero__delegate` | Apel MCP nativ în interiorul `codex sandbox` |

---

## 📊 Benchmark-uri

### 1. Rulări reale măsurate (Kimi K3.1 Pro)

36 de rulări reale de subagenți pe `kth/kimi-k3.1-pro` (`reasoningEffort: high`) în interiorul DeepSeek Harness `0.2.2-rc.5`: 6 sarcini de programare/cercetare × 3 runde alternante × 2 grupuri. Ambele grupuri au primit prompturi de sarcini identice la nivel de byte. Datele brute și scripturile se află în [`bench/`](../../bench/README.md).

| Metrică (18 rulări per grup) | `spawn` nativ | Subzero | Modificare |
| :--- | ---: | ---: | ---: |
| **Rata de trecere a verificatorului** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 rulări trecute |
| **Token-uri medii de intrare** (incl. cache) | 122,563 | **21,144** | **-83%** (mediană -85%) |
| **Token-uri medii de ieșire** | 3,677 | **2,333** | **-37%** |
| **Cost mediu per sarcină** (prețuri de listă) | $0.0956 | **$0.0400** | **-58%** |
| **Timp mediu de execuție** | 175.7s | **86.6s** | **-51%** |
| **Apeluri medii către model per sarcină** | 9.3 | **3.6** | **-61%** |

| Sarcină | Treceri native | Treceri Subzero | Token-uri intrare native | Token-uri intrare Subzero | Cost nativ | Cost Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Suprasarcina prefixului static (fără apeluri către model)

Fiecare tură plătește promptul de sistem și schemele instrumentelor înainte de orice text al sarcinii. Această estimare nu necesită niciun apel către model.

| Sursă | Instrumente trimise la fiecare tură | Prompt static + scheme | Token-uri aproximative |
| :--- | :---: | :---: | ---: |
| Subagent DSH nativ | 34 | Prefix de harness auditat ([sursă](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt de 208 cuvinte (1,268 caractere) + schemă de 752 caractere = **2,020 caractere** | **~505** |

**Limitări.** Benchmark-ul 1 acoperă 6 sarcini independente pe 1 model și 1 gazdă (interval de token-uri de intrare: nativ de la 24.7k la 263.5k, Subzero de la 1.4k la 96.7k). Cele 4 eșecuri de la `ledger-report` au apărut atunci când rezumatul din chat al unui subagent a menționat un comportament de calcul proporțional (proration) pe care fișierul său `REPORT.md` l-a omis; verificatorii au fost înghețați înainte de rulare. Benchmark-ul 2 este o estimare pe baza numărului de caractere la ~4 caractere/token, nu o măsurătoare cu tokenizer.

---

## ❓ Întrebări frecvente (FAQ)

<details>
<summary><strong>Îmi schimbă Subzero agentul principal?</strong></summary>
Nu. Agentul tău principal își păstrează instrumentele, prompturile și fluxul de aprobare existente. Subzero gestionează doar sarcinile delegate unui subagent.
</details>

<details>
<summary><strong>Funcționează cu modele mai mici?</strong></summary>
Modelele mai mici au adesea nevoie de limite structurate (guardrails). Politica implicită `auto` redirecționează modelele de nivel inferior înapoi către subagentul nativ al gazdei. Poți suprascrie acest comportament cu `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Unde sunt stocate transcrierile?</strong></summary>
Fiecare subagent scrie în propriul director izolat, aflat sub directorul de stare al gazdei sau sub directorul temporar al sistemului. Subzero nu scrie niciodată fișiere de sesiune în repository-ul tău și nu trimite telemetrie.
</details>

<details>
<summary><strong>Pot instala din sursă?</strong></summary>
Da. Clonează repository-ul, rulează `pnpm install && pnpm -r build` și urmează ghidul pentru fiecare gazdă din [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) sau [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Link-uri și credite

- [Metodologia benchmark-urilor și rezultatele brute](../../bench/README.md)
- [Ghid de contribuție](../../CONTRIBUTING.md) · [Jurnal de modificări (Changelog)](../../CHANGELOG.md)
- Inspirație de design: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Mai multe proiecte de [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Comunitate parteneră: [LINUX DO](https://linux.do/)

## 📄 Licență

[MIT](../../LICENSE)

## Istoricul stelelor

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
