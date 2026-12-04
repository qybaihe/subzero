<div align="center">

<img src="../assets/logo.svg" alt="Sub Zero logo" width="96" />

# Sub Zero

**El humano en el bucle principal. Subagentes en un único shell.**
Subagentes de bucle mínimo para DeepSeek Harness, Pi, Kimi Code y OpenAI Codex, todos sobre un núcleo compartido en TypeScript.

**94.4% de tasa de aciertos · 83% menos tokens de entrada · 58% menor costo**
<sub>Medido en Kimi K3.1 Pro en 36 ejecuciones reales de subagentes. <a href="#-benchmarks">Ver benchmarks ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-instalación-e-inicio-con-un-solo-comando"><img alt="Hosts compatibles" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmarks"><img alt="Medido" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="Licencia" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · **Español** · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Sub Zero banner" width="100%" />
</p>

**Sub Zero** ofrece a los subagentes de tu agente de código un único shell, control sobre su propia memoria y un medidor de uso en tiempo real. Tu agente principal conserva sus herramientas, preguntas y aprobaciones habituales. Los subagentes delegados se ejecutan sin supervisión sobre un núcleo compartido en TypeScript (`@subzero/core`).

- **El agente principal sigue siendo interactivo.** Nada cambia en tu conversación habitual.
- **Los subagentes reciben una sola herramienta.** `bash(command, timeout_s, description)` con tiempos de espera elegidos por el modelo.
- **Los subagentes editan su propio contexto.** Cada subagente recorta `transcript.json` con comandos de shell.
- **Cada turno muestra un medidor.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **El sandbox del host sigue activo.** Se heredan `ctx.shell` de DSH y Seatbelt/Landlock de Codex.

> [!NOTE]
> Sub Zero funciona mejor con modelos de frontera (frontier). En modelos más pequeños, la política `auto` predeterminada mantiene el subagente nativo de tu host.

---

## 🚀 Instalación e inicio con un solo comando

Requiere Node.js `>=22.19.0`. Elige tu agente de código a continuación.

### DeepSeek Harness

**App de escritorio / web:** abre **Plugins → Add plugin**, pega esta URL y haz clic en **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**O instálalo desde la CLI con un solo comando:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Inicio:** abre DeepSeek Harness (o ejecuta `dsh web`), inicia una **nueva sesión** y pide al agente que delegue una tarea a `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Inicio:** ejecuta `pi`. Pídele que use `subagent` para una tarea y pulsa `Ctrl+O` en la TUI para expandir la tarjeta del subagente.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Inicio:** ejecuta `kimi` (o `/reload` en una sesión abierta). Define `SUBZERO_API_KEY` (o `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) en tu entorno. Las llamadas integradas a `Agent` se redirigen automáticamente a `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Inicio:** ejecuta `codex`, abre `/hooks` una vez y aprueba el hook `SessionStart` de Sub Zero. Luego pide a Codex que delegue una tarea con `mcp__subzero__delegate`. El directorio de tu proyecto se detecta automáticamente.

### Después, pídele a tu agente

```text
Delega la corrección de los tests que fallan a un subagente. Indícale el comando de pruebas y pídele una entrega con la lista de archivos modificados y la salida de los tests.
```

---

## 🧠 Cómo funciona

```mermaid
flowchart LR
  A["Tú + Agente principal\n(todas las herramientas y aprobaciones)"] -->|"descripción clara de la tarea"| B["Subagente de Sub Zero\n(prompt de ~200 palabras + bash)"]
  B -->|"ejecutar comando"| C["Shell / sandbox del host"]
  C -->|"salida"| B
  B <-->|"recortar historial"| D["transcript.json"]
  B -->|"cada turno"| E["medidor de uso [harness]"]
  B -->|"entrega final"| A
```

| Host | Nombre de la herramienta | Lo que ves |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Resultado del subagente con el medidor `[harness]` final |
| Pi | `subagent` | Tarjeta nativa de la TUI con estado en vivo, costo y detalles con `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Fila de herramienta `subzero: delegate` (llamadas a `Agent` redirigidas) |
| OpenAI Codex | `mcp__subzero__delegate` | Llamada MCP nativa dentro de `codex sandbox` |

---

## 📊 Benchmarks

### 1. Ejecuciones reales medidas (Kimi K3.1 Pro)

36 ejecuciones reales de subagentes en `kth/kimi-k3.1-pro` (`reasoningEffort: high`) dentro de DeepSeek Harness `0.2.2-rc.5`: 6 tareas de código/investigación × 3 rondas alternadas × 2 grupos. Ambos grupos recibieron prompts de tarea idénticos byte a byte. Los datos brutos y los scripts están en [`bench/`](../../bench/README.md).

| Métrica (18 ejecuciones por grupo) | `spawn` nativo | Sub Zero | Cambio |
| :--- | ---: | ---: | ---: |
| **Tasa de acierto del verificador** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 ejecuciones aprobadas |
| **Media de tokens de entrada** (incl. caché) | 122,563 | **21,144** | **-83%** (mediana -85%) |
| **Media de tokens de salida** | 3,677 | **2,333** | **-37%** |
| **Costo medio por tarea** (precios de lista) | $0.0956 | **$0.0400** | **-58%** |
| **Tiempo real medio** | 175.7s | **86.6s** | **-51%** |
| **Media de llamadas al modelo por tarea** | 9.3 | **3.6** | **-61%** |

| Tarea | Acierto nativo | Acierto Sub Zero | Tokens entrada nativo | Tokens entrada Sub Zero | Costo nativo | Costo Sub Zero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Sobrecarga estática del prefijo (sin llamadas al modelo)

Cada turno paga por el prompt del sistema y los esquemas de herramientas antes de cualquier texto de la tarea. Esta estimación no requiere ninguna llamada al modelo.

| Fuente | Herramientas enviadas por turno | Prompt estático + esquemas | Tokens aprox. |
| :--- | :---: | :---: | ---: |
| Subagente nativo de DSH | 34 | Prefijo del harness auditado ([fuente](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Sub Zero** | **1** (`bash`) | Prompt de 208 palabras (1,268 caracteres) + esquema de 752 caracteres = **2,020 caracteres** | **~505** |

**Límites.** El benchmark 1 cubre 6 tareas autocontenidas en 1 modelo y 1 host (rango de tokens de entrada: nativo de 24.7k a 263.5k, Sub Zero de 1.4k a 96.7k). Los 4 fallos de `ledger-report` ocurrieron cuando el resumen del chat de un subagente mencionaba un comportamiento de prorrateo que su archivo `REPORT.md` omitía; los verificadores se congelaron antes de la ejecución. El benchmark 2 es una estimación por número de caracteres a ~4 caracteres/token, no una medición con un tokenizador.

---

## ❓ Preguntas frecuentes

<details>
<summary><strong>¿Sub Zero modifica mi agente principal?</strong></summary>
No. Tu agente principal conserva sus herramientas, prompts y flujo de aprobación existentes. Sub Zero solo gestiona las tareas delegadas a un subagente.
</details>

<details>
<summary><strong>¿Funciona con modelos más pequeños?</strong></summary>
Los modelos más pequeños suelen necesitar barandillas estructuradas. La política `auto` predeterminada devuelve los modelos de menor nivel al subagente nativo del host. Puedes anular este comportamiento con `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>¿Dónde se guardan las transcripciones?</strong></summary>
Cada subagente escribe en su propio directorio aislado dentro del directorio de estado del host o el directorio temporal del sistema. Sub Zero nunca escribe archivos de sesión en tu repositorio ni envía telemetría.
</details>

<details>
<summary><strong>¿Puedo instalarlo desde el código fuente?</strong></summary>
Sí. Clona el repositorio, ejecuta `pnpm install && pnpm -r build` y sigue la guía de tu host en [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) o [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Enlaces y créditos

- [Metodología de benchmarks y resultados brutos](../../bench/README.md)
- [Guía de contribución](../../CONTRIBUTING.md) · [Registro de cambios](../../CHANGELOG.md)
- Inspiración de diseño: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Más proyectos de [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)

## 📄 Licencia

[MIT](../../LICENSE)

## Historial de estrellas

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Gráfico del historial de estrellas de qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
