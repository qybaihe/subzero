<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Humano no loop principal. Subagentes em um único shell.**
Subagentes de loop mínimo para DeepSeek Harness, Pi, Kimi Code e OpenAI Codex, todos em um único núcleo TypeScript compartilhado.

**94.4% de taxa de acerto · 83% menos tokens de entrada · 58% de custo menor**
<sub>Medido no Kimi K3.1 Pro em 36 execuções reais de subagentes. <a href="#-benchmarks">Ver benchmarks ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-instalação-e-início-em-uma-linha"><img alt="Hosts" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-benchmarks"><img alt="Measured" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="License" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · **Português (Brasil)** · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** dá aos subagentes do seu agente de codificação um único shell, controle sobre a própria memória e um medidor de uso em tempo real. Seu agente principal mantém suas ferramentas normais, perguntas e aprovações. Os subagentes delegados rodam sem supervisão em um único núcleo TypeScript compartilhado (`@subzero/core`).

- **O agente principal continua interativo.** Nada muda na sua conversa normal.
- **Os subagentes recebem uma única ferramenta.** `bash(command, timeout_s, description)` com tempos limite escolhidos pelo modelo.
- **Os subagentes editam o próprio contexto.** Cada subagente reduz o `transcript.json` com comandos de shell.
- **Cada turno mostra um medidor.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **O sandbox do host continua ativo.** O `ctx.shell` do DSH e o Seatbelt/Landlock do Codex são herdados.

> [!NOTE]
> O Subzero funciona melhor com modelos de fronteira. Em modelos menores, a política padrão `auto` mantém o subagente nativo do seu host.

---

## 🚀 Instalação e início em uma linha

Requer Node.js `>=22.19.0`. Escolha seu agente de codificação abaixo.

### DeepSeek Harness

**App Desktop / Web:** abra **Plugins → Add plugin**, cole esta URL e clique em **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Ou instale com uma linha na CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Iniciar:** abra o DeepSeek Harness (ou execute `dsh web`), inicie uma **nova sessão** e peça ao agente para delegar uma tarefa ao `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Iniciar:** execute `pi`. Peça para ele usar `subagent` em uma tarefa e pressione `Ctrl+O` na TUI para expandir o cartão do subagente.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Iniciar:** execute `kimi` (ou `/reload` em uma sessão aberta). Defina `SUBZERO_API_KEY` (ou `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) no seu ambiente. Chamadas internas de `Agent` são roteadas automaticamente para `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Iniciar:** execute `codex`, abra `/hooks` uma vez e aprove o hook `SessionStart` do Subzero. Depois, peça ao Codex para delegar uma tarefa com `mcp__subzero__delegate`. O diretório do seu projeto é detectado automaticamente.

### Depois, peça ao seu agente

```text
Delegue a correção dos testes que estão falhando a um subagente. Passe a ele o comando de teste e peça um resumo de entrega listando os arquivos alterados e a saída dos testes.
```

---

## 🧠 Como funciona

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Nome da ferramenta | O que você vê |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Resultado do subagente com o medidor final `[harness]` |
| Pi | `subagent` | Cartão TUI nativo com status ao vivo, custo e detalhes em `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Linha da ferramenta `subzero: delegate` (chamadas de `Agent` redirecionadas) |
| OpenAI Codex | `mcp__subzero__delegate` | Chamada MCP nativa dentro de `codex sandbox` |

---

## 📊 Benchmarks

### 1. Execuções reais medidas (Kimi K3.1 Pro)

36 execuções reais de subagentes em `kth/kimi-k3.1-pro` (`reasoningEffort: high`) dentro do DeepSeek Harness `0.2.2-rc.5`: 6 tarefas de codificação/pesquisa × 3 rodadas alternadas × 2 grupos. Ambos os grupos receberam prompts de tarefa byte a byte idênticos. Os dados brutos e scripts estão em [`bench/`](../../bench/README.md).

| Métrica (18 execuções por grupo) | `spawn` nativo | Subzero | Mudança |
| :--- | ---: | ---: | ---: |
| **Taxa de aprovação no verificador** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 execuções aprovadas |
| **Média de tokens de entrada** (incl. cache) | 122,563 | **21,144** | **-83%** (mediana -85%) |
| **Média de tokens de saída** | 3,677 | **2,333** | **-37%** |
| **Custo médio por tarefa** (preços de tabela) | $0.0956 | **$0.0400** | **-58%** |
| **Tempo real médio** | 175.7s | **86.6s** | **-51%** |
| **Média de chamadas ao modelo por tarefa** | 9.3 | **3.6** | **-61%** |

| Tarefa | Aprovações nativas | Aprovações Subzero | Tokens entrada nativos | Tokens entrada Subzero | Custo nativo | Custo Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Sobrecarga estática do prefixo (sem chamadas ao modelo)

Cada turno paga pelo prompt do sistema e pelos esquemas de ferramentas antes de qualquer texto da tarefa. Esta estimativa não exige nenhuma chamada ao modelo.

| Fonte | Ferramentas enviadas por turno | Prompt estático + esquemas | Tokens aprox. |
| :--- | :---: | :---: | ---: |
| Subagente nativo do DSH | 34 | Prefixo do harness auditado ([fonte](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt de 208 palavras (1,268 caracteres) + esquema de 752 caracteres = **2,020 caracteres** | **~505** |

**Limites.** O Benchmark 1 cobre 6 tarefas autocontidas em 1 modelo e 1 host (faixa de tokens de entrada: nativo de 24.7k a 263.5k, Subzero de 1.4k a 96.7k). As 4 falhas em `ledger-report` ocorreram quando o resumo de chat de um subagente mencionou um comportamento de rateio proporcional que seu arquivo `REPORT.md` omitiu; os verificadores foram congelados antes da execução. O Benchmark 2 é uma estimativa de contagem de caracteres de ~4 caracteres/token, não uma medição por tokenizador.

---

## ❓ Perguntas frequentes (FAQ)

<details>
<summary><strong>O Subzero altera meu agente principal?</strong></summary>
Não. Seu agente principal mantém suas ferramentas, prompts e fluxo de aprovação existentes. O Subzero cuida apenas das tarefas delegadas a um subagente.
</details>

<details>
<summary><strong>Funciona com modelos menores?</strong></summary>
Modelos menores geralmente precisam de trilhos de proteção estruturados. A política padrão `auto` redireciona modelos de nível inferior de volta para o subagente nativo do host. Você pode substituir isso com `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Onde as transcrições ficam armazenadas?</strong></summary>
Cada subagente grava em seu próprio diretório isolado dentro do diretório de estado do host ou do diretório temporário do sistema. O Subzero nunca grava arquivos de sessão no seu repositório e não envia telemetria.
</details>

<details>
<summary><strong>Posso instalar a partir do código-fonte?</strong></summary>
Sim. Clone o repositório, execute `pnpm install && pnpm -r build` e siga o guia específico do seu host em [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) ou [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Links e créditos

- [Metodologia de benchmark e resultados brutos](../../bench/README.md)
- [Guia de contribuição](../../CONTRIBUTING.md) · [Changelog](../../CHANGELOG.md)
- Inspiração de design: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Mais projetos de [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Comunidade parceira: [LINUX DO](https://linux.do/)

## 📄 Licença

[MIT](../../LICENSE)

## Histórico de estrelas

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Gráfico do histórico de estrelas de qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
