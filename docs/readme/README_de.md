<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Mensch in der Hauptschleife. Subagenten auf einer einzigen Shell.**
Subagenten mit minimaler Schleife für DeepSeek Harness, Pi, Kimi Code und OpenAI Codex, alle auf einem gemeinsamen TypeScript-Kern.

**94.4% Erfolgsquote · 83% weniger Eingabe-Tokens · 58% geringere Kosten**
<sub>Gemessen auf Kimi K3.1 Pro über 36 reale Subagenten-Läufe. <a href="#-benchmarks">Benchmarks ansehen ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-installation--start-mit-einem-befehl"><img alt="Unterstützte Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmarks"><img alt="Gemessen" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="Lizenz" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · **Deutsch** · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** gibt den Subagenten Ihres Coding-Agenten eine einzige Shell, die Kontrolle über ihren eigenen Speicher und eine Live-Verbrauchsanzeige. Ihr Hauptagent behält seine gewohnten Werkzeuge, Rückfragen und Genehmigungen. Delegierte Subagenten arbeiten unbeaufsichtigt auf einem gemeinsamen TypeScript-Kern (`@subzero/core`).

- **Der Hauptagent bleibt interaktiv.** In Ihrer normalen Unterhaltung ändert sich nichts.
- **Subagenten erhalten ein Werkzeug.** `bash(command, timeout_s, description)` mit vom Modell gewählten Timeouts.
- **Subagenten bearbeiten ihren eigenen Kontext.** Jeder Subagent kürzt `transcript.json` mit Shell-Befehlen.
- **Jeder Zug zeigt eine Verbrauchsanzeige.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Die Host-Sandbox bleibt aktiv.** DSH `ctx.shell` sowie Codex Seatbelt/Landlock werden vererbt.

> [!NOTE]
> Subzero funktioniert am besten mit Frontier-Modellen. Bei kleineren Modellen behält die standardmäßige `auto`-Richtlinie den nativen Subagenten Ihres Hosts bei.

---

## 🚀 Installation & Start mit einem Befehl

Erfordert Node.js `>=22.19.0`. Wählen Sie unten Ihren Coding-Agenten aus.

### DeepSeek Harness

**Desktop- / Web-App:** Öffnen Sie **Plugins → Add plugin**, fügen Sie diese URL ein und klicken Sie auf **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Oder Installation per CLI mit einem Befehl:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Start:** Öffnen Sie DeepSeek Harness (oder führen Sie `dsh web` aus), starten Sie eine **neue Sitzung** und bitten Sie den Agenten, eine Aufgabe an `subagent_freehand` zu delegieren.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Start:** Führen Sie `pi` aus. Bitten Sie ihn, `subagent` für eine Aufgabe zu verwenden, und drücken Sie `Ctrl+O` in der TUI, um die Subagent-Karte aufzuklappen.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Start:** Führen Sie `kimi` aus (oder `/reload` in einer offenen Sitzung). Setzen Sie `SUBZERO_API_KEY` (oder `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) in Ihrer Umgebung. Integrierte `Agent`-Aufrufe werden automatisch an `mcp__subzero__delegate` weitergeleitet.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Start:** Führen Sie `codex` aus, öffnen Sie einmal `/hooks` und genehmigen Sie den `SessionStart`-Hook von Subzero. Bitten Sie Codex anschließend, eine Aufgabe mit `mcp__subzero__delegate` zu delegieren. Ihr Projektverzeichnis wird automatisch erkannt.

### Bitten Sie dann Ihren Agenten

```text
Delegiere das Beheben der fehlschlagenden Tests an einen Subagenten. Gib ihm den Testbefehl und bitte um eine Übergabe mit der Liste der geänderten Dateien und der Testausgabe.
```

---

## 🧠 Funktionsweise

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Werkzeugname | Was Sie sehen |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Ergebnis des Subagenten mit abschließender `[harness]`-Anzeige |
| Pi | `subagent` | Native TUI-Karte mit Live-Status, Kosten und `Ctrl+O`-Details |
| Kimi Code | `mcp__subzero__delegate` | Werkzeugzeile `subzero: delegate` (`Agent`-Aufrufe umgeleitet) |
| OpenAI Codex | `mcp__subzero__delegate` | Nativer MCP-Aufruf innerhalb von `codex sandbox` |

---

## 📊 Benchmarks

### 1. Reale, gemessene Läufe (Kimi K3.1 Pro)

36 reale Subagent-Läufe auf `kth/kimi-k3.1-pro` (`reasoningEffort: high`) in DeepSeek Harness `0.2.2-rc.5`: 6 Coding-/Rechercheaufgaben × 3 abwechselnde Runden × 2 Testarme. Beide Testarme erhielten byteidentische Aufgaben-Prompts. Rohdaten und Skripte liegen in [`bench/`](../../bench/README.md).

| Metrik (18 Läufe pro Testarm) | Nativer `spawn` | Subzero | Veränderung |
| :--- | ---: | ---: | ---: |
| **Bestehensquote des Verifizierers** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 bestandene Läufe |
| **Durchschnittliche Eingabetokens** (inkl. Cache) | 122,563 | **21,144** | **-83%** (Median -85%) |
| **Durchschnittliche Ausgabetokens** | 3,677 | **2,333** | **-37%** |
| **Durchschnittliche Kosten pro Aufgabe** (Listenpreise) | $0.0956 | **$0.0400** | **-58%** |
| **Durchschnittliche Laufzeit** | 175.7s | **86.6s** | **-51%** |
| **Durchschnittliche Modellaufrufe pro Aufgabe** | 9.3 | **3.6** | **-61%** |

| Aufgabe | Nativ bestanden | Subzero bestanden | Nativ Eingabetokens | Subzero Eingabetokens | Nativ Kosten | Subzero Kosten |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Statischer Präfix-Overhead (keine Modellaufrufe)

Jeder Zug bezahlt den System-Prompt und die Werkzeug-Schemata, bevor überhaupt Aufgabentext folgt. Diese Schätzung erfordert keinen einzigen Modellaufruf.

| Quelle | Pro Zug gesendete Werkzeuge | Statischer Prompt + Schemata | Ca. Tokens |
| :--- | :---: | :---: | ---: |
| Nativer DSH-Subagent | 34 | Geprüftes Harness-Präfix ([Quelle](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208-Wörter-Prompt (1,268 Zeichen) + 752-Zeichen-Schema = **2,020 Zeichen** | **~505** |

**Grenzen.** Benchmark 1 umfasst 6 in sich geschlossene Aufgaben auf 1 Modell und 1 Host (Eingabetoken-Bereich: nativ 24.7k bis 263.5k, Subzero 1.4k bis 96.7k). Die 4 Fehlschläge bei `ledger-report` traten auf, wenn die Chat-Zusammenfassung eines Subagenten eine anteilige Berechnung (Proration) erwähnte, die in dessen Datei `REPORT.md` fehlte; die Verifizierer wurden vor dem Lauf eingefroren. Benchmark 2 ist eine Zeichenzahl-Schätzung bei ~4 Zeichen/Token, keine Tokenizer-Messung.

---

## ❓ FAQ

<details>
<summary><strong>Verändert Subzero meinen Hauptagenten?</strong></summary>
Nein. Ihr Hauptagent behält seine vorhandenen Werkzeuge, Prompts und den Genehmigungsablauf. Subzero übernimmt nur Aufgaben, die an einen Subagenten delegiert werden.
</details>

<details>
<summary><strong>Funktioniert es mit kleineren Modellen?</strong></summary>
Kleinere Modelle benötigen oft strukturierte Leitplanken. Die standardmäßige `auto`-Richtlinie leitet Modelle niedrigerer Stufen zurück an den nativen Subagenten des Hosts. Sie können dies mit `policy: { mode: "always" }` überschreiben.
</details>

<details>
<summary><strong>Wo werden Transkripte gespeichert?</strong></summary>
Jeder Subagent schreibt in sein eigenes isoliertes Verzeichnis unter dem Host-Zustandsverzeichnis oder dem temporären Systemverzeichnis. Subzero schreibt niemals Sitzungsdateien in Ihr Repository und sendet keine Telemetrie.
</details>

<details>
<summary><strong>Kann ich stattdessen aus dem Quellcode installieren?</strong></summary>
Ja. Klonen Sie das Repository, führen Sie `pnpm install && pnpm -r build` aus und folgen Sie der Anleitung für den jeweiligen Host in [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) oder [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Links & Credits

- [Benchmark-Methodik & Rohdaten](../../bench/README.md)
- [Leitfaden für Beiträge](../../CONTRIBUTING.md) · [Änderungsprotokoll](../../CHANGELOG.md)
- Design-Inspiration: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Weitere Projekte von [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Community-Partner: [LINUX DO](https://linux.do/)

## 📄 Lizenz

[MIT](../../LICENSE)

## Star-Verlauf

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star-Verlaufsdiagramm für qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
