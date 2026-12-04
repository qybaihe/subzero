<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Ο άνθρωπος στον κύριο βρόχο. Υποπράκτορες σε ένα ενιαίο shell.**
Υποπράκτορες ελάχιστου βρόχου για DeepSeek Harness, Pi, Kimi Code και OpenAI Codex, όλοι σε έναν κοινό πυρήνα TypeScript.

**94.4% ποσοστό επιτυχίας · 83% λιγότερα token εισόδου · 58% χαμηλότερο κόστος**
<sub>Μετρήθηκε στο Kimi K3.1 Pro σε 36 πραγματικές εκτελέσεις υποπρακτόρων. <a href="#-benchmarks">Δείτε τα benchmarks ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-εγκατάσταση-με-μία-εντολή-και-εκκίνηση"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmarks"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · **Ελληνικά** · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

Το **Subzero** παρέχει στους υποπράκτορες του coding agent σας ένα ενιαίο shell, έλεγχο της δικής τους μνήμης και έναν ζωντανό μετρητή κατανάλωσης. Ο κύριος agent σας διατηρεί τα συνηθισμένα εργαλεία, τις ερωτήσεις και τις εγκρίσεις του. Οι υποπράκτορες στους οποίους ανατίθενται εργασίες λειτουργούν χωρίς επίβλεψη πάνω σε έναν κοινό πυρήνα TypeScript (`@subzero/core`).

- **Ο κύριος agent παραμένει διαδραστικός.** Τίποτα δεν αλλάζει στην κανονική σας συνομιλία.
- **Οι υποπράκτορες λαμβάνουν ένα μόνο εργαλείο.** Το `bash(command, timeout_s, description)` με χρονικά όρια που επιλέγει το μοντέλο.
- **Οι υποπράκτορες επεξεργάζονται το δικό τους πλαίσιο.** Κάθε θυγατρικός υποπράκτορας περικόπτει το `transcript.json` με εντολές shell.
- **Κάθε γύρος εμφανίζει έναν μετρητή.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Το sandbox του host παραμένει ενεργό.** Κληρονομούνται το DSH `ctx.shell` και τα Codex Seatbelt/Landlock.

> [!NOTE]
> Το Subzero αποδίδει καλύτερα με κορυφαία μοντέλα (frontier models). Σε μικρότερα μοντέλα, η προεπιλεγμένη πολιτική `auto` διατηρεί τον εγγενή υποπράκτορα του host σας.

---

## 🚀 Εγκατάσταση με μία εντολή και εκκίνηση

Απαιτείται Node.js `>=22.19.0`. Επιλέξτε τον coding agent σας παρακάτω.

### DeepSeek Harness

**Εφαρμογή Desktop / Web:** ανοίξτε **Plugins → Add plugin**, επικολλήστε αυτό το URL και κάντε κλικ στο **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Ή εγκατάσταση μέσω CLI με μία εντολή:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Εκκίνηση:** ανοίξτε το DeepSeek Harness (ή εκτελέστε `dsh web`), ξεκινήστε μια **νέα συνεδρία** και ζητήστε από τον agent να αναθέσει μια εργασία στο `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Εκκίνηση:** εκτελέστε `pi`. Ζητήστε του να χρησιμοποιήσει το `subagent` για μια εργασία και πατήστε `Ctrl+O` στο TUI για να αναπτύξετε την κάρτα του υποπράκτορα.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Εκκίνηση:** εκτελέστε `kimi` (ή `/reload` σε μια ανοιχτή συνεδρία). Ορίστε τη μεταβλητή `SUBZERO_API_KEY` (ή `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) στο περιβάλλον σας. Οι ενσωματωμένες κλήσεις `Agent` δρομολογούνται αυτόματα στο `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Εκκίνηση:** εκτελέστε `codex`, ανοίξτε το `/hooks` μία φορά και εγκρίνετε το hook `SessionStart` του Subzero. Στη συνέχεια, ζητήστε από το Codex να αναθέσει μια εργασία με το `mcp__subzero__delegate`. Ο κατάλογος του έργου σας εντοπίζεται αυτόματα.

### Στη συνέχεια, ρωτήστε τον agent σας

```text
Ανάθεσε τη διόρθωση των αποτυχημένων tests σε έναν υποπράκτορα. Δώσε του την εντολή εκτέλεσης των tests και ζήτα μια τελική αναφορά με τη λίστα των αρχείων που άλλαξαν και το αποτέλεσμα των tests.
```

---

## 🧠 Πώς λειτουργεί

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Όνομα εργαλείου | Τι βλέπετε |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Αποτέλεσμα υποπράκτορα με τον τελικό μετρητή `[harness]` |
| Pi | `subagent` | Εγγενής κάρτα TUI με ζωντανή κατάσταση, κόστος και λεπτομέρειες με `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Γραμμή εργαλείου `subzero: delegate` (αναδρομολογημένες κλήσεις `Agent`) |
| OpenAI Codex | `mcp__subzero__delegate` | Εγγενής κλήση MCP εντός του `codex sandbox` |

---

## 📊 Benchmarks

### 1. Πραγματικές μετρημένες εκτελέσεις (Kimi K3.1 Pro)

36 πραγματικές εκτελέσεις υποπρακτόρων στο `kth/kimi-k3.1-pro` (`reasoningEffort: high`) εντός του DeepSeek Harness `0.2.2-rc.5`: 6 εργασίες προγραμματισμού/έρευνας × 3 εναλλασσόμενοι γύροι × 2 ομάδες. Και οι δύο ομάδες έλαβαν prompts εργασιών πανομοιότυπα ως προς το byte. Τα ακατέργαστα δεδομένα και τα scripts βρίσκονται στο [`bench/`](../../bench/README.md).

| Μέτρηση (18 εκτελέσεις ανά ομάδα) | Εγγενές `spawn` | Subzero | Μεταβολή |
| :--- | ---: | ---: | ---: |
| **Ποσοστό επιτυχίας επαλήθευσης** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 επιτυχημένες εκτελέσεις |
| **Μέσος όρος tokens εισόδου** (συμπ. cache) | 122,563 | **21,144** | **-83%** (διάμεσος -85%) |
| **Μέσος όρος tokens εξόδου** | 3,677 | **2,333** | **-37%** |
| **Μέσο κόστος ανά εργασία** (τιμοκατάλογος) | $0.0956 | **$0.0400** | **-58%** |
| **Μέσος πραγματικός χρόνος** | 175.7s | **86.6s** | **-51%** |
| **Μέσος αριθμός κλήσεων μοντέλου ανά εργασία** | 9.3 | **3.6** | **-61%** |

| Εργασία | Εγγενής επιτυχία | Επιτυχία Subzero | Εγγενή in-tok | Subzero in-tok | Εγγενές κόστος | Κόστος Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Στατικό κόστος προθέματος (χωρίς κλήσεις μοντέλου)

Σε κάθε γύρο χρεώνονται το system prompt και τα σχήματα εργαλείων πριν από οποιοδήποτε κείμενο εργασίας. Αυτή η εκτίμηση δεν απαιτεί καμία κλήση μοντέλου.

| Πηγή | Εργαλεία ανά γύρο | Στατικό prompt + σχήματα | Περίπου tokens |
| :--- | :---: | :---: | ---: |
| Εγγενής υποπράκτορας DSH | 34 | Ελεγμένο πρόθεμα harness ([πηγή](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt 208 λέξεων (1,268 χαρακτήρες) + σχήμα 752 χαρακτήρων = **2,020 χαρακτήρες** | **~505** |

**Όρια.** Το benchmark 1 καλύπτει 6 αυτόνομες εργασίες σε 1 μοντέλο και 1 host (εύρος tokens εισόδου: εγγενές 24.7k έως 263.5k, Subzero 1.4k έως 96.7k). Οι 4 αποτυχίες του `ledger-report` συνέβησαν όταν η περίληψη συνομιλίας ενός υποπράκτορα ανέφερε συμπεριφορά αναλογικού υπολογισμού (proration) την οποία παρέλειψε το αρχείο `REPORT.md`. Οι επαληθευτές είχαν παγώσει πριν από την εκτέλεση. Το benchmark 2 είναι μια εκτίμηση βάσει πλήθους χαρακτήρων με ~4 χαρακτήρες/token, όχι μέτρηση με tokenizer.

---

## ❓ Συχνές ερωτήσεις (FAQ)

<details>
<summary><strong>Αλλάζει το Subzero τον κύριο agent μου;</strong></summary>
Όχι. Ο κύριος agent σας διατηρεί τα υπάρχοντα εργαλεία, prompts και τη ροή εγκρίσεων. Το Subzero διαχειρίζεται μόνο εργασίες που ανατίθενται σε υποπράκτορα.
</details>

<details>
<summary><strong>Λειτουργεί με μικρότερα μοντέλα;</strong></summary>
Τα μικρότερα μοντέλα συχνά χρειάζονται δομημένους περιορισμούς (guardrails). Η προεπιλεγμένη πολιτική `auto` δρομολογεί τα μοντέλα χαμηλότερης κατηγορίας πίσω στον εγγενή υποπράκτορα του host. Μπορείτε να το παρακάμψετε με `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Πού αποθηκεύονται οι μεταγραφές (transcripts);</strong></summary>
Κάθε υποπράκτορας γράφει στον δικό του απομονωμένο κατάλογο, εντός του καταλόγου κατάστασης του host ή του προσωρινού καταλόγου του συστήματος. Το Subzero δεν γράφει ποτέ αρχεία συνεδρίας στο αποθετήριό σας και δεν στέλνει τηλεμετρία.
</details>

<details>
<summary><strong>Μπορώ να το εγκαταστήσω από τον πηγαίο κώδικα;</strong></summary>
Ναι. Κλωνοποιήστε το αποθετήριο, εκτελέστε `pnpm install && pnpm -r build` και ακολουθήστε τον οδηγό ανά host στα [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) ή [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Σύνδεσμοι και εύσημα

- [Μεθοδολογία benchmarks και ακατέργαστα αποτελέσματα](../../bench/README.md)
- [Οδηγός συνεισφοράς](../../CONTRIBUTING.md) · [Ιστορικό αλλαγών](../../CHANGELOG.md)
- Πηγή έμπνευσης για τον σχεδιασμό: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Περισσότερα έργα από τον [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Φιλική κοινότητα: [LINUX DO](https://linux.do/)

## 📄 Άδεια χρήσης

[MIT](../../LICENSE)

## Ιστορικό αστεριών

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
