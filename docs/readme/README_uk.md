<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Людина в головному циклі. Субагенти в одній оболонці.**
Субагенти з мінімальним циклом для DeepSeek Harness, Pi, Kimi Code та OpenAI Codex, усі на спільному ядрі TypeScript.

**94.4% рівень проходження · 83% менше вхідних токенів · 58% нижча вартість**
<sub>Виміряно на Kimi K3.1 Pro у 36 реальних запусках субагентів. <a href="#-бенчмарки">Дивитися бенчмарки ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-встановлення-та-запуск-однією-командою"><img alt="Підтримувані хости" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-бенчмарки"><img alt="Виміряно" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="Ліцензія" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · **Українська** · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** надає субагентам вашого агента програмування єдину оболонку, контроль над власною пам'яттю та лічильник використання в реальному часі. Ваш головний агент зберігає звичні інструменти, запитання та затвердження. Делеговані субагенти працюють без нагляду на спільному ядрі TypeScript (`@subzero/core`).

- **Головний агент залишається інтерактивним.** У вашій звичайній розмові нічого не змінюється.
- **Субагенти отримують один інструмент.** `bash(command, timeout_s, description)` із тайм-аутами, які обирає модель.
- **Субагенти редагують власний контекст.** Кожен дочірній агент скорочує `transcript.json` командами оболонки.
- **Кожен хід показує лічильник.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Пісочниця хоста залишається увімкненою.** Успадковуються `ctx.shell` від DSH та Seatbelt/Landlock від Codex.

> [!NOTE]
> Subzero найкраще працює з моделями рівня frontier. На менших моделях типова політика `auto` залишає рідного субагента вашого хоста.

---

## 🚀 Встановлення та запуск однією командою

Потрібен Node.js `>=22.19.0`. Оберіть свого агента програмування нижче.

### DeepSeek Harness

**Десктопний / вебзастосунок:** відкрийте **Plugins → Add plugin**, вставте цю URL-адресу та натисніть **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Або встановлення одним рядком через CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Початок роботи:** відкрийте DeepSeek Harness (або запустіть `dsh web`), почніть **нову сесію** та попросіть агента делегувати завдання до `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Початок роботи:** запустіть `pi`. Попросіть його використати `subagent` для завдання та натисніть `Ctrl+O` у TUI, щоб розгорнути картку субагента.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Початок роботи:** запустіть `kimi` (або `/reload` у відкритій сесії). Встановіть `SUBZERO_API_KEY` (або `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) у вашому середовищі. Вбудовані виклики `Agent` автоматично перенаправляються до `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Початок роботи:** запустіть `codex`, один раз відкрийте `/hooks` і затвердьте хук `SessionStart` від Subzero. Потім попросіть Codex делегувати завдання за допомогою `mcp__subzero__delegate`. Каталог вашого проєкту визначається автоматично.

### Потім поставте завдання своєму агенту

```text
Делегуй виправлення тестів, що падають, субагенту. Дай йому команду для запуску тестів і попроси підсумок зі списком змінених файлів та виводом тестів.
```

---

## 🧠 Як це працює

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Хост | Назва інструмента | Що ви бачите |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Результат субагента з фінальним лічильником `[harness]` |
| Pi | `subagent` | Нативна картка TUI зі статусом у реальному часі, вартістю та деталями за `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Рядок інструмента `subzero: delegate` (виклики `Agent` перенаправлено) |
| OpenAI Codex | `mcp__subzero__delegate` | Нативний виклик MCP усередині `codex sandbox` |

---

## 📊 Бенчмарки

### 1. Реальні виміряні запуски (Kimi K3.1 Pro)

36 реальних запусків субагентів на `kth/kimi-k3.1-pro` (`reasoningEffort: high`) у DeepSeek Harness `0.2.2-rc.5`: 6 завдань із програмування/дослідження × 3 раунди по черзі × 2 групи. Обидві групи отримали побайтово ідентичні промпти завдань. Сирі дані та скрипти знаходяться в [`bench/`](../../bench/README.md).

| Метрика (18 запусків у групі) | Нативний `spawn` | Subzero | Зміна |
| :--- | ---: | ---: | ---: |
| **Частка проходження верифікатора** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 успішні запуски |
| **Середні вхідні токени** (з кешем) | 122,563 | **21,144** | **-83%** (медіана -85%) |
| **Середні вихідні токени** | 3,677 | **2,333** | **-37%** |
| **Середня вартість завдання** (за прайсом) | $0.0956 | **$0.0400** | **-58%** |
| **Середній час виконання** | 175.7s | **86.6s** | **-51%** |
| **Середня кількість викликів моделі на завдання** | 9.3 | **3.6** | **-61%** |

| Завдання | Успіх (нативний) | Успіх (Subzero) | Вхідні токени (нативний) | Вхідні токени (Subzero) | Вартість (нативний) | Вартість (Subzero) |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Статичні накладні витрати префікса (без викликів моделі)

Кожен хід оплачує системний промпт і схеми інструментів ще до тексту завдання. Ця оцінка не потребує жодного виклику моделі.

| Джерело | Інструментів за хід | Статичний промпт + схеми | Прибл. токенів |
| :--- | :---: | :---: | ---: |
| Нативний субагент DSH | 34 | Перевірений префікс раннера ([джерело](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Промпт на 208 слів (1,268 символів) + схема на 752 символи = **2,020 символів** | **~505** |

**Обмеження.** Бенчмарк 1 охоплює 6 автономних завдань на 1 моделі та 1 хості (діапазон вхідних токенів: нативний від 24.7k до 263.5k, Subzero від 1.4k до 96.7k). Усі 4 невдачі `ledger-report` сталися тоді, коли підсумок субагента в чаті згадував пропорційне нарахування (proration), якого не було в його файлі `REPORT.md`; верифікатори були зафіксовані до запуску. Бенчмарк 2 є оцінкою за кількістю символів (~4 символи/токен), а не вимірюванням токенізатором.

---

## ❓ Часті запитання

<details>
<summary><strong>Чи змінює Subzero мого головного агента?</strong></summary>
Ні. Ваш головний агент зберігає наявні інструменти, промпти та процес затвердження. Subzero опрацьовує лише завдання, делеговані субагенту.
</details>

<details>
<summary><strong>Чи працює він із меншими моделями?</strong></summary>
Меншим моделям часто потрібні структуровані обмеження. Типова політика `auto` перенаправляє моделі нижчого рівня до нативного субагента хоста. Ви можете перевизначити це за допомогою `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Де зберігаються транскрипти?</strong></summary>
Кожен субагент пише у власний ізольований каталог у каталозі стану хоста або системному тимчасовому каталозі. Subzero ніколи не записує файли сесій у ваш репозиторій і не надсилає телеметрію.
</details>

<details>
<summary><strong>Чи можна встановити з вихідного коду?</strong></summary>
Так. Склонуйте репозиторій, виконайте `pnpm install && pnpm -r build` і дотримуйтесь інструкцій для вашого хоста в [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) або [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Посилання та подяки

- [Методологія бенчмарків та сирі результати](../../bench/README.md)
- [Посібник із внеску](../../CONTRIBUTING.md) · [Журнал змін](../../CHANGELOG.md)
- Натхнення в дизайні: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Інші проєкти від [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Дружня спільнота: [LINUX DO](https://linux.do/)

## 📄 Ліцензія

[MIT](../../LICENSE)

## Історія зірок

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Графік історії зірок для qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
