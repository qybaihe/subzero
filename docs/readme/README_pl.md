<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Człowiek w głównej pętli. Subagenci na jednej powłoce.**
Subagenci o minimalnej pętli dla DeepSeek Harness, Pi, Kimi Code i OpenAI Codex, wszyscy na jednym wspólnym rdzeniu TypeScript.

**94.4% skuteczności · 83% mniej tokenów wejściowych · 58% niższy koszt**
<sub>Pomiary wykonano na Kimi K3.1 Pro w 36 rzeczywistych uruchomieniach subagentów. <a href="#-benchmarki">Zobacz benchmarki ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-instalacja-jednym-poleceniem-i-start"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-benchmarki"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · **Polski** · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** daje subagentom Twojego agenta kodującego jedną powłokę, kontrolę nad własną pamięcią i miernik zużycia na żywo. Twój główny agent zachowuje swoje zwykłe narzędzia, pytania i zatwierdzenia. Delegowani subagenci działają bez nadzoru na jednym wspólnym rdzeniu TypeScript (`@subzero/core`).

- **Główny agent pozostaje interaktywny.** Nic się nie zmienia w Twojej zwykłej rozmowie.
- **Subagenci otrzymują jedno narzędzie.** `bash(command, timeout_s, description)` z limitami czasu wybieranymi przez model.
- **Subagenci sami edytują swój kontekst.** Każdy podrzędny agent przycina `transcript.json` za pomocą poleceń powłoki.
- **Każda tura pokazuje miernik.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Piaskownica hosta pozostaje włączona.** `ctx.shell` w DSH oraz Seatbelt/Landlock w Codex są dziedziczone.

> [!NOTE]
> Subzero działa najlepiej z modelami z czołówki (frontier). W przypadku mniejszych modeli domyślna polityka `auto` zachowuje natywnego subagenta Twojego hosta.

---

## 🚀 Instalacja jednym poleceniem i start

Wymaga Node.js `>=22.19.0`. Wybierz poniżej swojego agenta kodującego.

### DeepSeek Harness

**Aplikacja desktopowa / webowa:** otwórz **Plugins → Add plugin**, wklej ten URL i kliknij **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Albo instalacja jednym poleceniem w CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Start:** otwórz DeepSeek Harness (lub uruchom `dsh web`), rozpocznij **nową sesję** i poproś agenta o delegowanie zadania do `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Start:** uruchom `pi`. Poproś go o użycie `subagent` do zadania i naciśnij `Ctrl+O` w TUI, aby rozwinąć kartę subagenta.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Start:** uruchom `kimi` (lub wpisz `/reload` w otwartej sesji). Ustaw `SUBZERO_API_KEY` (lub `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) w swoim środowisku. Wbudowane wywołania `Agent` są automatycznie kierowane do `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Start:** uruchom `codex`, otwórz raz `/hooks` i zatwierdź hook `SessionStart` od Subzero. Następnie poproś Codex o delegowanie zadania za pomocą `mcp__subzero__delegate`. Katalog Twojego projektu jest wykrywany automatycznie.

### Następnie poproś swojego agenta

```text
Zdeleguj naprawę nieprzechodzących testów do subagenta. Podaj mu polecenie testowe i poproś o podsumowanie końcowe z listą zmienionych plików oraz wynikiem testów.
```

---

## 🧠 Jak to działa

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Nazwa narzędzia | Co widzisz |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Wynik subagenta z końcowym miernikiem `[harness]` |
| Pi | `subagent` | Natywna karta TUI ze statusem na żywo, kosztem i szczegółami pod `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Wiersz narzędzia `subzero: delegate` (przekierowane wywołania `Agent`) |
| OpenAI Codex | `mcp__subzero__delegate` | Natywne wywołanie MCP wewnątrz `codex sandbox` |

---

## 📊 Benchmarki

### 1. Rzeczywiste przebiegi z pomiarem (Kimi K3.1 Pro)

36 rzeczywistych przebiegów subagenta na `kth/kimi-k3.1-pro` (`reasoningEffort: high`) wewnątrz DeepSeek Harness `0.2.2-rc.5`: 6 zadań kodowania/badawczych × 3 naprzemienne rundy × 2 warianty. Oba warianty otrzymały identyczne bajt w bajt prompty zadań. Surowe dane i skrypty znajdują się w [`bench/`](../../bench/README.md).

| Metryka (18 przebiegów na wariant) | Natywny `spawn` | Subzero | Zmiana |
| :--- | ---: | ---: | ---: |
| **Odsetek zaliczonych weryfikacji** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 zaliczone przebiegi |
| **Średnia liczba tokenów wejściowych** (z pamięcią podręczną) | 122,563 | **21,144** | **-83%** (mediana -85%) |
| **Średnia liczba tokenów wyjściowych** | 3,677 | **2,333** | **-37%** |
| **Średni koszt zadania** (ceny katalogowe) | $0.0956 | **$0.0400** | **-58%** |
| **Średni czas rzeczywisty** | 175.7s | **86.6s** | **-51%** |
| **Średnia liczba wywołań modelu na zadanie** | 9.3 | **3.6** | **-61%** |

| Zadanie | Zaliczone (natywny) | Zaliczone (Subzero) | Tokeny wej. (natywny) | Tokeny wej. (Subzero) | Koszt (natywny) | Koszt (Subzero) |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Stały narzut prefiksu (bez wywołań modelu)

Każda tura pokrywa koszt promptu systemowego i schematów narzędzi jeszcze przed jakimkolwiek tekstem zadania. Oszacowanie to nie wymaga żadnych wywołań modelu.

| Źródło | Narzędzia wysyłane w każdej turze | Statyczny prompt + schematy | Przybliżona liczba tokenów |
| :--- | :---: | :---: | ---: |
| Natywny subagent DSH | 34 | Zaudytowany prefiks harnessu ([źródło](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt 208 słów (1,268 znaków) + schemat 752 znaki = **2,020 znaków** | **~505** |

**Ograniczenia.** Benchmark 1 obejmuje 6 niezależnych zadań na 1 modelu i 1 hoście (zakres tokenów wejściowych: natywny od 24.7k do 263.5k, Subzero od 1.4k do 96.7k). 4 niepowodzenia `ledger-report` wystąpiły, gdy podsumowanie czatu subagenta wspominało o rozliczaniu proporcjonalnym, które zostało pominięte w jego pliku `REPORT.md`; weryfikatory zostały zamrożone przed przebiegiem. Benchmark 2 to szacunek na podstawie liczby znaków przy założeniu ~4 znaków na token, a nie pomiar tokenizerem.

---

## ❓ Najczęstsze pytania (FAQ)

<details>
<summary><strong>Czy Subzero zmienia mojego głównego agenta?</strong></summary>
Nie. Twój główny agent zachowuje dotychczasowe narzędzia, prompty i proces zatwierdzania. Subzero obsługuje wyłącznie zadania delegowane do subagenta.
</details>

<details>
<summary><strong>Czy to działa z mniejszymi modelami?</strong></summary>
Mniejsze modele często potrzebują ustrukturyzowanych zabezpieczeń. Domyślna polityka `auto` kieruje modele niższego poziomu z powrotem do natywnego subagenta hosta. Możesz to zmienić za pomocą `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Gdzie przechowywane są transkrypcje?</strong></summary>
Każdy subagent zapisuje dane we własnym izolowanym katalogu w katalogu stanu hosta lub systemowym katalogu tymczasowym. Subzero nigdy nie zapisuje plików sesji w Twoim repozytorium i nie wysyła żadnej telemetrii.
</details>

<details>
<summary><strong>Czy mogę zamiast tego zainstalować ze źródeł?</strong></summary>
Tak. Sklonuj repozytorium, uruchom `pnpm install && pnpm -r build` i postępuj zgodnie z przewodnikiem dla swojego hosta w [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) lub [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Linki i podziękowania

- [Metodologia benchmarków i surowe wyniki](../../bench/README.md)
- [Przewodnik kontrybutora](../../CONTRIBUTING.md) · [Lista zmian](../../CHANGELOG.md)
- Inspiracja projektowa: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Więcej projektów [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Społeczność partnerska: [LINUX DO](https://linux.do/)

## 📄 Licencja

[MIT](../../LICENSE)

## Historia gwiazdek

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Wykres historii gwiazdek dla qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
