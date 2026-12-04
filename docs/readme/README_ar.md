<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**الإنسان في الحلقة الرئيسية. وكلاء فرعيون على موجه أوامر واحد.**
وكلاء فرعيون بحلقة دنيا لكل من DeepSeek Harness وPi وKimi Code وOpenAI Codex، جميعهم على نواة TypeScript واحدة مشتركة.

**معدل نجاح 94.4% · رموز إدخال أقل بنسبة 83% · تكلفة أقل بنسبة 58%**
<sub>تم القياس على Kimi K3.1 Pro عبر 36 تشغيلًا حقيقيًا لوكلاء فرعيين. <a href="#-مقاييس-الأداء">اطّلع على مقاييس الأداء ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-التثبيت-والبدء-بسطر-واحد"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-مقاييس-الأداء"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · **العربية** · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

يمنح **Subzero** الوكلاء الفرعيين لوكيل البرمجة الخاص بك موجه أوامر واحدًا، وتحكمًا في ذاكرتهم الخاصة، وعدادًا مباشرًا للاستهلاك. يحتفظ وكيلك الرئيسي بأدواته المعتادة وأسئلته وموافقاته. ويعمل الوكلاء الفرعيون المفوَّضون دون إشراف على نواة TypeScript واحدة مشتركة (`@subzero/core`).

- **يبقى الوكيل الرئيسي تفاعليًا.** لا يتغير شيء في محادثتك المعتادة.
- **يحصل الوكلاء الفرعيون على أداة واحدة.** الأداة هي `bash(command, timeout_s, description)` مع مهلات زمنية يختارها النموذج.
- **يحرر الوكلاء الفرعيون سياقهم بأنفسهم.** يقوم كل وكيل فرعي بتهذيب `transcript.json` باستخدام أوامر shell.
- **يعرض كل دور عدادًا.** يظهر بصيغة `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **تظل بيئة العزل (sandbox) للمضيف مفعّلة.** يتم توريث `ctx.shell` في DSH وSeatbelt/Landlock في Codex.

> [!NOTE]
> يعمل Subzero بأفضل شكل مع النماذج المتقدمة (frontier models). وفي النماذج الأصغر، تحافظ سياسة `auto` الافتراضية على الوكيل الفرعي الأصلي للمضيف.

---

## 🚀 التثبيت والبدء بسطر واحد

يتطلب Node.js `>=22.19.0`. اختر وكيل البرمجة الخاص بك أدناه.

### DeepSeek Harness

**تطبيق سطح المكتب / الويب:** افتح **Plugins → Add plugin**، والصق عنوان URL هذا، ثم انقر على **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**أو التثبيت بسطر واحد عبر واجهة سطر الأوامر (CLI):**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**البدء:** افتح DeepSeek Harness (أو شغّل `dsh web`)، وابدأ **جلسة جديدة**، واطلب من الوكيل تفويض مهمة إلى `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**البدء:** شغّل `pi`. اطلب منه استخدام `subagent` لمهمة ما، واضغط `Ctrl+O` في واجهة TUI لتوسيع بطاقة الوكيل الفرعي.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**البدء:** شغّل `kimi` (أو `/reload` في جلسة مفتوحة). عيّن `SUBZERO_API_KEY` (أو `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) في بيئتك. يتم توجيه استدعاءات `Agent` المدمجة تلقائيًا إلى `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**البدء:** شغّل `codex`، وافتح `/hooks` مرة واحدة، ووافق على خطاف `SessionStart` الخاص بـ Subzero. ثم اطلب من Codex تفويض مهمة باستخدام `mcp__subzero__delegate`. يتم اكتشاف مجلد مشروعك تلقائيًا.

### ثم اطلب من وكيلك

```text
فوّض إصلاح الاختبارات الفاشلة إلى وكيل فرعي. زوّده بأمر تشغيل الاختبارات واطلب منه تسليمًا نهائيًا يسرد الملفات المتغيرة ومخرجات الاختبار.
```

---

## 🧠 كيف يعمل

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| المضيف | اسم الأداة | ما تراه |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | نتيجة الوكيل الفرعي مع عداد `[harness]` النهائي |
| Pi | `subagent` | بطاقة TUI أصلية مع الحالة المباشرة والتكلفة وتفاصيل `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | صف أداة `subzero: delegate` (إعادة توجيه استدعاءات `Agent`) |
| OpenAI Codex | `mcp__subzero__delegate` | استدعاء MCP أصلي داخل `codex sandbox` |

---

## 📊 مقاييس الأداء

### 1. تشغيلات حقيقية مقاسة (Kimi K3.1 Pro)

36 تشغيلًا حقيقيًا لوكيل فرعي على `kth/kimi-k3.1-pro` (`reasoningEffort: high`) داخل DeepSeek Harness `0.2.2-rc.5`: 6 مهام برمجية وبحثية × 3 جولات متناوبة × مجموعتين. تلقت كلتا المجموعتين موجهات مهام متطابقة بايتًا ببايت. توجد البيانات الخام والسكربتات في [`bench/`](../../bench/README.md).

| المقياس (18 تشغيلًا لكل مجموعة) | `spawn` الأصلي | Subzero | التغيير |
| :--- | ---: | ---: | ---: |
| **معدل اجتياز المدقق** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 تشغيلات ناجحة |
| **متوسط رموز الإدخال** (شاملاً الذاكرة المؤقتة) | 122,563 | **21,144** | **-83%** (الوسيط -85%) |
| **متوسط رموز الإخراج** | 3,677 | **2,333** | **-37%** |
| **متوسط التكلفة لكل مهمة** (الأسعار المعلنة) | $0.0956 | **$0.0400** | **-58%** |
| **متوسط الزمن الفعلي المنقضي** | 175.7s | **86.6s** | **-51%** |
| **متوسط استدعاءات النموذج لكل مهمة** | 9.3 | **3.6** | **-61%** |

| المهمة | نجاح الأصلي | نجاح Subzero | رموز الإدخال (الأصلي) | رموز الإدخال (Subzero) | تكلفة الأصلي | تكلفة Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. عبء البادئة الثابتة (بدون استدعاءات للنموذج)

في كل دور، يتم احتساب تكلفة موجه النظام ومخططات الأدوات قبل أي نص للمهمة. لا يتطلب هذا التقدير أي استدعاءات للنموذج.

| المصدر | الأدوات المرسلة في كل دور | الموجه الثابت + المخططات | الرموز التقريبية |
| :--- | :---: | :---: | ---: |
| الوكيل الفرعي الأصلي في DSH | 34 | بادئة الحاضنة المدققة ([المصدر](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | موجه من 208 كلمات (1,268 حرفًا) + مخطط من 752 حرفًا = **2,020 حرفًا** | **~505** |

**الحدود.** يغطي مقياس الأداء 1 ست مهام مستقلة بذاتها على نموذج واحد ومضيف واحد (نطاق رموز الإدخال: الأصلي من 24.7k إلى 263.5k، وSubzero من 1.4k إلى 96.7k). وقعت حالات الفشل الأربع في `ledger-report` عندما ذكر ملخص الدردشة لوكيل فرعي سلوك التسعير التناسبي الذي أغفله ملف `REPORT.md` الخاص به؛ وتم تجميد المدققين قبل التشغيل. مقياس الأداء 2 هو تقدير لعدد الأحرف بمعدل ~4 أحرف لكل رمز، وليس قياسًا بأداة ترميز (tokenizer).

---

## ❓ الأسئلة الشائعة

<details>
<summary><strong>هل يغيّر Subzero وكيلي الرئيسي؟</strong></summary>
لا. يحتفظ وكيلك الرئيسي بأدواته وموجهاته وتدفق الموافقات الحالي. يتولى Subzero فقط المهام المفوضة إلى وكيل فرعي.
</details>

<details>
<summary><strong>هل يعمل مع النماذج الأصغر؟</strong></summary>
تحتاج النماذج الأصغر غالبًا إلى ضوابط توجيهية منظمة. تعيد سياسة `auto` الافتراضية توجيه النماذج من الفئات الأدنى إلى الوكيل الفرعي الأصلي للمضيف. يمكنك تجاوز ذلك باستخدام `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>أين تُخزَّن النصوص المسجلة (transcripts)؟</strong></summary>
يكتب كل وكيل فرعي في مجلده المعزول الخاص ضمن مجلد حالة المضيف أو المجلد المؤقت للنظام. لا يكتب Subzero أبدًا ملفات الجلسات في مستودعك، ولا يرسل أي بيانات قياس عن بُعد (telemetry).
</details>

<details>
<summary><strong>هل يمكنني التثبيت من المصدر بدلاً من ذلك؟</strong></summary>
نعم. استنسخ المستودع، وشغّل `pnpm install && pnpm -r build`، واتبع الدليل الخاص بكل مضيف في [`packages/dsh`](../../packages/dsh/README.md) أو [`packages/pi`](../../packages/pi/README.md) أو [`packages/kimi`](../../packages/kimi/README.md) أو [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 روابط وشكر

- [منهجية مقاييس الأداء والنتائج الخام](../../bench/README.md)
- [دليل المساهمة](../../CONTRIBUTING.md) · [سجل التغييرات](../../CHANGELOG.md)
- مصدر إلهام التصميم: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- المزيد من مشاريع [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- المجتمع الصديق: [LINUX DO](https://linux.do/)

## 📄 الترخيص

[MIT](../../LICENSE)

## سجل النجوم

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="مخطط سجل النجوم لمشروع qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
