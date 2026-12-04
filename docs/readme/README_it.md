<div align="center">

<img src="../assets/logo.svg" alt="Sub Zero logo" width="96" />

# Sub Zero

**Umano nel loop principale. Subagent su una singola shell.**
Subagent a loop minimo per DeepSeek Harness, Pi, Kimi Code e OpenAI Codex, tutti su un unico core TypeScript condiviso.

**94.4% di tasso di successo · 83% di token di input in meno · 58% di costo in meno**
<sub>Misurato su Kimi K3.1 Pro in 36 esecuzioni reali di subagent. <a href="#-benchmark">Vedi i benchmark ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-installazione-con-una-riga-e-avvio"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmark"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · **Italiano** · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Sub Zero banner" width="100%" />
</p>

**Sub Zero** offre ai subagent del tuo coding agent una singola shell, il controllo sulla propria memoria e un contatore dei consumi in tempo reale. Il tuo agente principale conserva i suoi normali strumenti, domande e approvazioni. I subagent delegati operano senza supervisione su un unico core TypeScript condiviso (`@subzero/core`).

- **L'agente principale resta interattivo.** Nulla cambia nella tua normale conversazione.
- **I subagent ricevono un solo strumento.** `bash(command, timeout_s, description)` con timeout scelti dal modello.
- **I subagent modificano il proprio contesto.** Ogni subagent riduce `transcript.json` tramite comandi shell.
- **Ogni turno mostra un contatore.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **La sandbox dell'host resta attiva.** DSH `ctx.shell` e Codex Seatbelt/Landlock vengono ereditati.

> [!NOTE]
> Sub Zero offre il meglio con i modelli frontier. Con i modelli più piccoli, la policy predefinita `auto` mantiene il subagent nativo del tuo host.

---

## 🚀 Installazione con una riga e avvio

Richiede Node.js `>=22.19.0`. Scegli il tuo coding agent qui sotto.

### DeepSeek Harness

**App Desktop / Web:** apri **Plugins → Add plugin**, incolla questo URL e fai clic su **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Oppure installa da CLI con una riga:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Avvio:** apri DeepSeek Harness (oppure esegui `dsh web`), avvia una **nuova sessione** e chiedi all'agente di delegare un'attività a `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Avvio:** esegui `pi`. Chiedigli di usare `subagent` per un'attività e premi `Ctrl+O` nella TUI per espandere la scheda del subagent.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Avvio:** esegui `kimi` (oppure `/reload` in una sessione aperta). Imposta `SUBZERO_API_KEY` (o `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) nel tuo ambiente. Le chiamate integrate ad `Agent` vengono instradate automaticamente a `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Avvio:** esegui `codex`, apri `/hooks` una volta e approva l'hook `SessionStart` di Sub Zero. Poi chiedi a Codex di delegare un'attività con `mcp__subzero__delegate`. La directory del progetto viene rilevata automaticamente.

### Poi chiedi al tuo agente

```text
Delega la correzione dei test che falliscono a un subagent. Forniscigli il comando dei test e chiedigli un riepilogo finale con l'elenco dei file modificati e l'output dei test.
```

---

## 🧠 Come funziona

```mermaid
flowchart LR
  A["Tu + Agente principale\n(strumenti e approvazioni completi)"] -->|"brief chiaro dell'attività"| B["Subagent Sub Zero\n(prompt di ~200 parole + bash)"]
  B -->|"esegue il comando"| C["Shell / sandbox dell'host"]
  C -->|"output"| B
  B <-->|"riduce la cronologia"| D["transcript.json"]
  B -->|"a ogni turno"| E["contatore dei consumi [harness]"]
  B -->|"consegna finale"| A
```

| Host | Nome dello strumento | Cosa vedi |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Risultato del subagent con il contatore `[harness]` finale |
| Pi | `subagent` | Scheda TUI nativa con stato in tempo reale, costo e dettagli tramite `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Riga dello strumento `subzero: delegate` (chiamate `Agent` reindirizzate) |
| OpenAI Codex | `mcp__subzero__delegate` | Chiamata MCP nativa all'interno di `codex sandbox` |

---

## 📊 Benchmark

### 1. Esecuzioni reali misurate (Kimi K3.1 Pro)

36 esecuzioni reali di subagent su `kth/kimi-k3.1-pro` (`reasoningEffort: high`) all'interno di DeepSeek Harness `0.2.2-rc.5`: 6 attività di codice/ricerca × 3 round alternati × 2 gruppi. Entrambi i gruppi hanno ricevuto prompt delle attività identici byte per byte. Dati grezzi e script sono disponibili in [`bench/`](../../bench/README.md).

| Metrica (18 esecuzioni per gruppo) | `spawn` nativo | Sub Zero | Variazione |
| :--- | ---: | ---: | ---: |
| **Tasso di superamento del verificatore** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 esecuzioni superate |
| **Token medi in input** (incl. cache) | 122,563 | **21,144** | **-83%** (mediana -85%) |
| **Token medi in output** | 3,677 | **2,333** | **-37%** |
| **Costo medio per attività** (prezzi di listino) | $0.0956 | **$0.0400** | **-58%** |
| **Tempo medio di esecuzione** | 175.7s | **86.6s** | **-51%** |
| **Chiamate medie al modello per attività** | 9.3 | **3.6** | **-61%** |

| Attività | Pass nativo | Pass Sub Zero | Token input nativo | Token input Sub Zero | Costo nativo | Costo Sub Zero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Overhead del prefisso statico (nessuna chiamata al modello)

A ogni turno si pagano il prompt di sistema e gli schemi degli strumenti prima di qualsiasi testo dell'attività. Questa stima non richiede alcuna chiamata al modello.

| Origine | Strumenti inviati a ogni turno | Prompt statico + schemi | Token approssimativi |
| :--- | :---: | :---: | ---: |
| Subagent DSH nativo | 34 | Prefisso harness verificato ([fonte](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Sub Zero** | **1** (`bash`) | Prompt di 208 parole (1,268 caratteri) + schema di 752 caratteri = **2,020 caratteri** | **~505** |

**Limiti.** Il benchmark 1 copre 6 attività autonome su 1 modello e 1 host (intervallo dei token in input: nativo da 24.7k a 263.5k, Sub Zero da 1.4k a 96.7k). I 4 fallimenti di `ledger-report` si sono verificati quando il riepilogo in chat di un subagent menzionava un comportamento di ripartizione proporzionale omesso nel relativo file `REPORT.md`; i verificatori sono stati congelati prima dell'esecuzione. Il benchmark 2 è una stima basata sul conteggio dei caratteri a ~4 caratteri/token, non una misurazione tramite tokenizer.

---

## ❓ Domande frequenti (FAQ)

<details>
<summary><strong>Sub Zero modifica il mio agente principale?</strong></summary>
No. Il tuo agente principale conserva gli strumenti, i prompt e il flusso di approvazione esistenti. Sub Zero gestisce solo le attività delegate a un subagent.
</details>

<details>
<summary><strong>Funziona con modelli più piccoli?</strong></summary>
I modelli più piccoli spesso necessitano di guardrail strutturati. La policy predefinita `auto` reindirizza i modelli di fascia inferiore al subagent nativo dell'host. Puoi ignorare questo comportamento con `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Dove vengono salvate le trascrizioni?</strong></summary>
Ogni subagent scrive nella propria directory isolata all'interno della directory di stato dell'host o della directory temporanea di sistema. Sub Zero non scrive mai file di sessione nel tuo repository e non invia alcuna telemetria.
</details>

<details>
<summary><strong>Posso installarlo dai sorgenti?</strong></summary>
Sì. Clona il repository, esegui `pnpm install && pnpm -r build` e segui la guida specifica per l'host in [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) o [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Link e crediti

- [Metodologia dei benchmark e risultati grezzi](../../bench/README.md)
- [Guida alla contribuzione](../../CONTRIBUTING.md) · [Changelog](../../CHANGELOG.md)
- Ispirazione di progettazione: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Altri progetti di [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)

## 📄 Licenza

[MIT](../../LICENSE)

## Cronologia delle stelle

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
