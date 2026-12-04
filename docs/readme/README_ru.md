<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Человек в главном цикле. Субагенты в одной оболочке.**
Минималистичные субагенты для DeepSeek Harness, Pi, Kimi Code и OpenAI Codex, работающие на едином общем ядре TypeScript.

**94.4% успешных проходов · на 83% меньше входных токенов · на 58% ниже стоимость**
<sub>Замерено на Kimi K3.1 Pro по 36 реальным запускам субагентов. <a href="#-бенчмарки">Смотрите бенчмарки ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-установка-и-запуск-одной-строкой"><img alt="Хосты" src="https://img.shields.io/badge/Хосты-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-бенчмарки"><img alt="Замеры" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_входных_токенов-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="Лицензия" src="https://img.shields.io/badge/Лицензия-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · **Русский** · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** даёт субагентам вашего кодового агента единую оболочку (shell), управление собственной памятью и счётчик использования в реальном времени. Главный агент сохраняет свои обычные инструменты, вопросы и подтверждения. Делегированные субагенты работают без участия человека на едином общем ядре TypeScript (`@subzero/core`).

- **Главный агент остаётся интерактивным.** В вашем обычном диалоге ничего не меняется.
- **У субагентов один инструмент.** `bash(command, timeout_s, description)` с тайм-аутами, которые выбирает модель.
- **Субагенты сами редактируют свой контекст.** Каждый дочерний агент сокращает `transcript.json` командами оболочки.
- **На каждом ходу показывается счётчик.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Песочница хоста остаётся включённой.** Наследуются DSH `ctx.shell` и Codex Seatbelt/Landlock.

> [!NOTE]
> Subzero лучше всего работает с передовыми моделями. На небольших моделях политика `auto` по умолчанию оставляет встроенного субагента вашего хоста.

---

## 🚀 Установка и запуск одной строкой

Требуется Node.js `>=22.19.0`. Выберите свой кодовый агент ниже.

### DeepSeek Harness

**Десктопное / веб-приложение:** откройте **Plugins → Add plugin**, вставьте этот URL и нажмите **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Или установка одной командой в CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Запуск:** откройте DeepSeek Harness (или выполните `dsh web`), начните **новую сессию** и попросите агента делегировать задачу через `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Запуск:** выполните `pi`. Попросите его использовать `subagent` для задачи и нажмите `Ctrl+O` в TUI, чтобы развернуть карточку субагента.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Запуск:** выполните `kimi` (или введите `/reload` в открытой сессии). Установите `SUBZERO_API_KEY` (или `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) в переменных окружения. Встроенные вызовы `Agent` автоматически перенаправляются в `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Запуск:** выполните `codex`, один раз откройте `/hooks` и одобрите хук `SessionStart` от Subzero. Затем попросите Codex делегировать задачу через `mcp__subzero__delegate`. Каталог вашего проекта определяется автоматически.

### Затем попросите своего агента

```text
Делегируй исправление падающих тестов субагенту. Передай ему команду запуска тестов и попроси в итоговом отчёте перечислить изменённые файлы и вывод тестов.
```

---

## 🧠 Как это работает

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Хост | Инструмент | Что вы видите |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Результат субагента с финальным счётчиком `[harness]` |
| Pi | `subagent` | Встроенная карточка TUI со статусом в реальном времени, стоимостью и деталями по `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Строка инструмента `subzero: delegate` (вызовы `Agent` перенаправлены) |
| OpenAI Codex | `mcp__subzero__delegate` | Встроенный вызов MCP внутри `codex sandbox` |

---

## 📊 Бенчмарки

### 1. Реальные замеренные запуски (Kimi K3.1 Pro)

36 реальных запусков субагентов на `kth/kimi-k3.1-pro` (`reasoningEffort: high`) внутри DeepSeek Harness `0.2.2-rc.5`: 6 задач на кодинг и исследование × 3 чередующихся раунда × 2 группы. Обе группы получили побайтово идентичные промпты. Исходные данные и скрипты находятся в [`bench/`](../../bench/README.md).

| Метрика (18 запусков в группе) | Встроенный `spawn` | Subzero | Изменение |
| :--- | ---: | ---: | ---: |
| **Доля прохождения проверок** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 успешных запуска |
| **Среднее число входных токенов** (вкл. кэш) | 122,563 | **21,144** | **-83%** (медиана -85%) |
| **Среднее число выходных токенов** | 3,677 | **2,333** | **-37%** |
| **Средняя стоимость задачи** (по прайс-листу) | $0.0956 | **$0.0400** | **-58%** |
| **Среднее реальное время** | 175.7s | **86.6s** | **-51%** |
| **Среднее число вызовов модели на задачу** | 9.3 | **3.6** | **-61%** |

| Задача | Успех встроенного | Успех Subzero | Входные токены встроенного | Входные токены Subzero | Стоимость встроенного | Стоимость Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Накладные расходы статического префикса (без вызовов модели)

Каждый ход оплачивает системный промпт и схемы инструментов до обработки текста задачи. Эта оценка не требует ни одного вызова модели.

| Источник | Инструментов на ход | Статический промпт + схемы | Примерно токенов |
| :--- | :---: | :---: | ---: |
| Встроенный субагент DSH | 34 | Проверенный префикс Harness ([источник](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Промпт на 208 слов (1,268 символов) + схема на 752 символа = **2,020 символов** | **~505** |

**Ограничения.** Бенчмарк 1 охватывает 6 самодостаточных задач на 1 модели и 1 хосте (диапазон входных токенов: встроенный от 24.7k до 263.5k, Subzero от 1.4k до 96.7k). 4 неудачи в `ledger-report` произошли, когда сводка субагента в чате упоминала пропорциональное начисление, опущенное в файле `REPORT.md`; верификаторы были зафиксированы до запуска. Бенчмарк 2 представляет собой оценку по количеству символов (~4 символа на токен), а не замер токенизатором.

---

## ❓ Частые вопросы

<details>
<summary><strong>Изменяет ли Subzero моего главного агента?</strong></summary>
Нет. Главный агент сохраняет свои инструменты, промпты и процесс подтверждений. Subzero обрабатывает только задачи, делегированные субагенту.
</details>

<details>
<summary><strong>Работает ли он с небольшими моделями?</strong></summary>
Небольшим моделям часто нужны структурированные ограничения. Политика `auto` по умолчанию возвращает модели более низкого уровня к встроенному субагенту хоста. Это можно переопределить через `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Где хранятся транскрипты?</strong></summary>
Каждый субагент пишет в собственный изолированный каталог внутри каталога состояния хоста или системного временного каталога. Subzero никогда не пишет файлы сессий в ваш репозиторий и не отправляет телеметрию.
</details>

<details>
<summary><strong>Можно ли установить из исходников?</strong></summary>
Да. Склонируйте репозиторий, выполните `pnpm install && pnpm -r build` и следуйте руководству для вашего хоста в [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) или [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Ссылки и благодарности

- [Методология бенчмарков и исходные результаты](../../bench/README.md)
- [Руководство для участников](../../CONTRIBUTING.md) · [Список изменений](../../CHANGELOG.md)
- Источник вдохновения: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Другие проекты [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Дружественное сообщество: [LINUX DO](https://linux.do/)

## 📄 Лицензия

[MIT](../../LICENSE)

## История звёзд

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
