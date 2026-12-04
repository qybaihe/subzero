<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Manusia di loop utama. Subagen dalam satu shell.**
Subagen dengan loop minimal untuk DeepSeek Harness, Pi, Kimi Code, dan OpenAI Codex, semuanya di atas satu inti TypeScript bersama.

**94.4% tingkat kelulusan · 83% lebih sedikit token input · 58% biaya lebih rendah**
<sub>Diukur pada Kimi K3.1 Pro dalam 36 eksekusi subagen nyata. <a href="#-benchmark">Lihat benchmark ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-instalasi-satu-baris--mulai"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-benchmark"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · **Bahasa Indonesia** · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** memberi subagen dari agen coding Anda satu shell, kendali atas memorinya sendiri, dan pengukur penggunaan secara langsung. Agen utama Anda tetap memiliki alat, pertanyaan, dan persetujuan seperti biasa. Subagen yang didelegasikan berjalan tanpa pengawasan di atas satu inti TypeScript bersama (`@subzero/core`).

- **Agen utama tetap interaktif.** Tidak ada yang berubah dalam percakapan normal Anda.
- **Subagen mendapatkan satu alat.** `bash(command, timeout_s, description)` dengan batas waktu yang dipilih oleh model.
- **Subagen mengedit konteksnya sendiri.** Setiap subagen memangkas `transcript.json` dengan perintah shell.
- **Setiap giliran menampilkan pengukur.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Sandbox host tetap aktif.** `ctx.shell` pada DSH serta Seatbelt/Landlock pada Codex tetap diwariskan.

> [!NOTE]
> Subzero bekerja paling baik dengan model frontier. Pada model yang lebih kecil, kebijakan default `auto` tetap menggunakan subagen bawaan host Anda.

---

## 🚀 Instalasi satu baris & mulai

Memerlukan Node.js `>=22.19.0`. Pilih agen coding Anda di bawah ini.

### DeepSeek Harness

**Aplikasi Desktop / Web:** buka **Plugins → Add plugin**, tempel URL ini, lalu klik **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Atau instalasi satu baris melalui CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Mulai:** buka DeepSeek Harness (atau jalankan `dsh web`), mulai **sesi baru**, lalu minta agen untuk mendelegasikan tugas ke `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Mulai:** jalankan `pi`. Minta agen menggunakan `subagent` untuk suatu tugas, lalu tekan `Ctrl+O` di TUI untuk memperluas kartu subagen.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Mulai:** jalankan `kimi` (atau `/reload` di sesi yang sedang terbuka). Atur `SUBZERO_API_KEY` (atau `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) di environment Anda. Pemanggilan `Agent` bawaan secara otomatis dialihkan ke `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Mulai:** jalankan `codex`, buka `/hooks` sekali, lalu setujui hook `SessionStart` milik Subzero. Setelah itu, minta Codex untuk mendelegasikan tugas dengan `mcp__subzero__delegate`. Direktori proyek Anda terdeteksi secara otomatis.

### Lalu minta agen Anda

```text
Delegasikan perbaikan pengujian yang gagal ke subagen. Berikan perintah pengujiannya dan minta serah terima yang mencantumkan file yang diubah serta output pengujian.
```

---

## 🧠 Cara kerja

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Nama alat | Yang Anda lihat |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Hasil subagen dengan pengukur akhir `[harness]` |
| Pi | `subagent` | Kartu TUI bawaan dengan status langsung, biaya, dan detail `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Baris alat `subzero: delegate` (pemanggilan `Agent` dialihkan) |
| OpenAI Codex | `mcp__subzero__delegate` | Pemanggilan MCP bawaan di dalam `codex sandbox` |

---

## 📊 Benchmark

### 1. Pengujian nyata terukur (Kimi K3.1 Pro)

36 pengujian subagen nyata pada `kth/kimi-k3.1-pro` (`reasoningEffort: high`) di dalam DeepSeek Harness `0.2.2-rc.5`: 6 tugas coding/riset × 3 putaran bergantian × 2 kelompok. Kedua kelompok menerima prompt tugas yang identik hingga tingkat byte. Data mentah dan skrip tersedia di [`bench/`](../../bench/README.md).

| Metrik (18 pengujian per kelompok) | `spawn` bawaan | Subzero | Perubahan |
| :--- | ---: | ---: | ---: |
| **Tingkat kelulusan verifikator** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 pengujian lulus |
| **Rata-rata token input** (termasuk cache) | 122,563 | **21,144** | **-83%** (median -85%) |
| **Rata-rata token output** | 3,677 | **2,333** | **-37%** |
| **Rata-rata biaya per tugas** (harga resmi) | $0.0956 | **$0.0400** | **-58%** |
| **Rata-rata waktu berjalan (wall time)** | 175.7s | **86.6s** | **-51%** |
| **Rata-rata pemanggilan model per tugas** | 9.3 | **3.6** | **-61%** |

| Tugas | Lulus bawaan | Lulus Subzero | Token input bawaan | Token input Subzero | Biaya bawaan | Biaya Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Overhead prefiks statis (tanpa pemanggilan model)

Setiap giliran membebankan biaya untuk prompt sistem dan skema alat sebelum teks tugas apa pun. Estimasi ini tidak memerlukan pemanggilan model sama sekali.

| Sumber | Alat dikirim setiap giliran | Prompt statis + skema | Perkiraan token |
| :--- | :---: | :---: | ---: |
| Subagen bawaan DSH | 34 | Prefiks harness yang telah diaudit ([sumber](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt 208 kata (1,268 karakter) + skema 752 karakter = **2,020 karakter** | **~505** |

**Batasan.** Benchmark 1 mencakup 6 tugas mandiri pada 1 model dan 1 host (rentang token input: bawaan 24.7k hingga 263.5k, Subzero 1.4k hingga 96.7k). Keempat kegagalan pada `ledger-report` terjadi ketika ringkasan chat subagen menyebutkan perilaku prorata yang dihilangkan dalam file `REPORT.md` miliknya; verifikator telah dibekukan sebelum pengujian dijalankan. Benchmark 2 adalah estimasi jumlah karakter sekitar ~4 karakter/token, bukan pengukuran dengan tokenizer.

---

## ❓ FAQ

<details>
<summary><strong>Apakah Subzero mengubah agen utama saya?</strong></summary>
Tidak. Agen utama Anda tetap mempertahankan alat, prompt, dan alur persetujuan yang sudah ada. Subzero hanya menangani tugas yang didelegasikan ke subagen.
</details>

<details>
<summary><strong>Apakah ini bekerja dengan model yang lebih kecil?</strong></summary>
Model yang lebih kecil sering kali membutuhkan pagar pengaman (guardrails) yang terstruktur. Kebijakan default `auto` mengalihkan model tingkat bawah kembali ke subagen bawaan host. Anda dapat menimpa perilaku ini dengan `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Di mana transkrip disimpan?</strong></summary>
Setiap subagen menulis ke direktori terisolasi miliknya sendiri di bawah direktori state host atau direktori temp sistem. Subzero tidak pernah menulis file sesi ke dalam repositori Anda dan tidak mengirimkan telemetri apa pun.
</details>

<details>
<summary><strong>Bisakah saya menginstal dari source?</strong></summary>
Bisa. Clone repo ini, jalankan `pnpm install && pnpm -r build`, lalu ikuti panduan untuk masing-masing host di [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md), atau [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Tautan & kredit

- [Metodologi benchmark & hasil mentah](../../bench/README.md)
- [Panduan kontribusi](../../CONTRIBUTING.md) · [Changelog](../../CHANGELOG.md)
- Inspirasi desain: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Proyek lainnya oleh [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Komunitas mitra: [LINUX DO](https://linux.do/)

## 📄 Lisensi

[MIT](../../LICENSE)

## Riwayat bintang

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Grafik riwayat bintang untuk qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
