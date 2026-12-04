<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**انسان در چرخه اصلی. ساب‌ایجنت‌ها روی یک شل واحد.**
ساب‌ایجنت‌هایی با حلقه حداقلی برای DeepSeek Harness، Pi، Kimi Code و OpenAI Codex؛ همگی روی یک هسته مشترک TypeScript.

**نرخ موفقیت 94.4% · 83% توکن ورودی کمتر · 58% هزینه کمتر**
<sub>اندازه‌گیری‌شده روی Kimi K3.1 Pro در 36 اجرای واقعی ساب‌ایجنت. <a href="#-بنچمارکها">مشاهده بنچمارک‌ها ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-نصب-و-شروع-با-یک-خط"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-بنچمارکها"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · **فارسی** · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** به ساب‌ایجنت‌های ایجنت کدنویسی شما یک شل واحد، کنترل حافظه خودشان و یک نمایشگر زنده مصرف می‌دهد. ایجنت اصلی شما ابزارها، پرسش‌ها و فرآیند تأیید معمول خود را حفظ می‌کند. ساب‌ایجنت‌های محول‌شده بدون نیاز به نظارت روی یک هسته مشترک TypeScript (`@subzero/core`) اجرا می‌شوند.

- **ایجنت اصلی تعاملی باقی می‌ماند.** هیچ تغییری در گفت‌وگوی عادی شما ایجاد نمی‌شود.
- **ساب‌ایجنت‌ها فقط یک ابزار می‌گیرند.** ابزار `bash(command, timeout_s, description)` با مهلت‌های زمانی که خود مدل انتخاب می‌کند.
- **ساب‌ایجنت‌ها کانتکست خود را ویرایش می‌کنند.** هر ساب‌ایجنت با دستورات شل، فایل `transcript.json` را هرس می‌کند.
- **هر نوبت یک نمایشگر مصرف نشان می‌دهد.** خروجی به شکل `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed` است.
- **سندباکس میزبان فعال می‌ماند.** `ctx.shell` در DSH و Seatbelt/Landlock در Codex به ارث برده می‌شوند.

> [!NOTE]
> Subzero با مدل‌های پیشرو (frontier) بهترین عملکرد را دارد. در مدل‌های کوچک‌تر، سیاست پیش‌فرض `auto` ساب‌ایجنت بومی میزبان شما را حفظ می‌کند.

---

## 🚀 نصب و شروع با یک خط

به Node.js `>=22.19.0` نیاز است. ایجنت کدنویسی خود را در ادامه انتخاب کنید.

### DeepSeek Harness

**اپلیکیشن دسکتاپ / وب:** بخش **Plugins → Add plugin** را باز کنید، این URL را جای‌گذاری کنید و روی **Install** کلیک کنید:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**یا نصب با یک خط در CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**شروع:** DeepSeek Harness را باز کنید (یا `dsh web` را اجرا کنید)، یک **نشست جدید** بسازید و از ایجنت بخواهید کاری را به `subagent_freehand` محول کند.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**شروع:** دستور `pi` را اجرا کنید. از آن بخواهید برای کاری از `subagent` استفاده کند و در رابط TUI کلید `Ctrl+O` را بزنید تا کارت ساب‌ایجنت باز شود.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**شروع:** دستور `kimi` را اجرا کنید (یا در نشست باز، `/reload` را وارد کنید). متغیر `SUBZERO_API_KEY` (یا `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) را در محیط خود تنظیم کنید. فراخوانی‌های داخلی `Agent` به‌طور خودکار به `mcp__subzero__delegate` هدایت می‌شوند.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**شروع:** دستور `codex` را اجرا کنید، یک بار `/hooks` را باز کنید و هوک `SessionStart` مربوط به Subzero را تأیید کنید. سپس از Codex بخواهید کاری را با `mcp__subzero__delegate` محول کند. پوشه پروژه شما به‌طور خودکار شناسایی می‌شود.

### سپس از ایجنت خود بخواهید

```text
رفع اشکال تست‌های ناموفق را به یک ساب‌ایجنت محول کن. دستور تست را به او بده و بخواه در خلاصه تحویل نهایی، فایل‌های تغییرکرده و خروجی تست‌ها را فهرست کند.
```

---

## 🧠 نحوه کار

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| میزبان | نام ابزار | آنچه می‌بینید |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | نتیجه ساب‌ایجنت همراه با نمایشگر نهایی `[harness]` |
| Pi | `subagent` | کارت بومی TUI با وضعیت زنده، هزینه و جزئیات `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | ردیف ابزار `subzero: delegate` (فراخوانی‌های `Agent` هدایت‌شده) |
| OpenAI Codex | `mcp__subzero__delegate` | فراخوانی بومی MCP درون `codex sandbox` |

---

## 📊 بنچمارک‌ها

### 1. اجراهای واقعی اندازه‌گیری‌شده (Kimi K3.1 Pro)

36 اجرای واقعی ساب‌ایجنت روی `kth/kimi-k3.1-pro` (`reasoningEffort: high`) درون DeepSeek Harness `0.2.2-rc.5`: 6 کار کدنویسی/پژوهش × 3 دور متناوب × 2 بازو. هر دو بازو پرامپت‌های کاملاً یکسان (بایت‌به‌بایت) دریافت کردند. داده‌های خام و اسکریپت‌ها در [`bench/`](../../bench/README.md) قرار دارند.

| معیار (18 اجرا در هر بازو) | `spawn` بومی | Subzero | تغییر |
| :--- | ---: | ---: | ---: |
| **نرخ قبولی در ارزیاب** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 اجرای قبول‌شده بیشتر |
| **میانگین توکن‌های ورودی** (به‌همراه کش) | 122,563 | **21,144** | **-83%** (میانه -85%) |
| **میانگین توکن‌های خروجی** | 3,677 | **2,333** | **-37%** |
| **میانگین هزینه هر کار** (قیمت‌های رسمی) | $0.0956 | **$0.0400** | **-58%** |
| **میانگین زمان واقعی اجرا** | 175.7s | **86.6s** | **-51%** |
| **میانگین فراخوانی مدل در هر کار** | 9.3 | **3.6** | **-61%** |

| کار | قبولی بومی | قبولی Subzero | توکن ورودی بومی | توکن ورودی Subzero | هزینه بومی | هزینه Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. سربار ثابت پیشوند (بدون فراخوانی مدل)

در هر نوبت، پیش از هر متن مربوط به کار، هزینه پرامپت سیستم و اسکیماهای ابزارها پرداخت می‌شود. این برآورد نیازی به هیچ فراخوانی مدل ندارد.

| منبع | ابزارهای ارسالی در هر نوبت | پرامپت ثابت + اسکیماها | توکن‌های تقریبی |
| :--- | :---: | :---: | ---: |
| ساب‌ایجنت بومی DSH | 34 | پیشوند ممیزی‌شده هارنس ([منبع](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | پرامپت 208 کلمه‌ای (1,268 نویسه) + اسکیمای 752 نویسه‌ای = **2,020 نویسه** | **~505** |

**محدودیت‌ها.** بنچمارک 1 شامل 6 کار مستقل روی 1 مدل و 1 میزبان است (بازه توکن‌های ورودی: بومی از 24.7k تا 263.5k و Subzero از 1.4k تا 96.7k). هر 4 شکست در `ledger-report` زمانی رخ داد که خلاصه گفت‌وگوی ساب‌ایجنت به رفتار تناسب‌سازی (proration) اشاره می‌کرد اما فایل `REPORT.md` آن این مورد را حذف کرده بود؛ ارزیاب‌ها پیش از اجرا منجمد شده بودند. بنچمارک 2 یک برآورد مبتنی بر تعداد نویسه با نرخ حدود ~4 نویسه به ازای هر توکن است، نه اندازه‌گیری با توکنایزر.

---

## ❓ پرسش‌های متداول

<details>
<summary><strong>آیا Subzero ایجنت اصلی من را تغییر می‌دهد؟</strong></summary>
خیر. ایجنت اصلی شما ابزارها، پرامپت‌ها و روند تأیید فعلی خود را حفظ می‌کند. Subzero فقط کارهایی را مدیریت می‌کند که به یک ساب‌ایجنت محول شده‌اند.
</details>

<details>
<summary><strong>آیا با مدل‌های کوچک‌تر هم کار می‌کند؟</strong></summary>
مدل‌های کوچک‌تر اغلب به چارچوب‌های حفاظتی ساختاریافته نیاز دارند. سیاست پیش‌فرض `auto` مدل‌های سطح پایین‌تر را دوباره به ساب‌ایجنت بومی میزبان هدایت می‌کند. می‌توانید این رفتار را با `policy: { mode: "always" }` تغییر دهید.
</details>

<details>
<summary><strong>رونوشت‌های گفت‌وگو (transcripts) کجا ذخیره می‌شوند؟</strong></summary>
هر ساب‌ایجنت در پوشه ایزوله مخصوص خود، زیر پوشه وضعیت میزبان یا پوشه موقت سیستم می‌نویسد. Subzero هرگز فایل‌های نشست را درون مخزن شما نمی‌نویسد و هیچ داده تله‌متری ارسال نمی‌کند.
</details>

<details>
<summary><strong>آیا می‌توانم از سورس کد نصب کنم؟</strong></summary>
بله. مخزن را کلون کنید، دستور `pnpm install && pnpm -r build` را اجرا کنید و راهنمای مخصوص میزبان خود را در [`packages/dsh`](../../packages/dsh/README.md)، [`packages/pi`](../../packages/pi/README.md)، [`packages/kimi`](../../packages/kimi/README.md) یا [`packages/codex`](../../packages/codex/README.md) دنبال کنید.
</details>

---

## 📚 پیوندها و اعتبارها

- [روش‌شناسی بنچمارک و نتایج خام](../../bench/README.md)
- [راهنمای مشارکت](../../CONTRIBUTING.md) · [تغییرات نسخه‌ها](../../CHANGELOG.md)
- الهام‌بخش طراحی: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- پروژه‌های بیشتر از [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- انجمن همکار: [LINUX DO](https://linux.do/)

## 📄 مجوز

[MIT](../../LICENSE)

## تاریخچه ستاره‌ها

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="نمودار تاریخچه ستاره‌های qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
