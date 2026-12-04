<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**사람은 메인 루프에, 서브에이전트는 하나의 셸에서.**
DeepSeek Harness, Pi, Kimi Code, OpenAI Codex를 위한 미니멀 루프 서브에이전트. 모두 하나의 공유 TypeScript 코어 위에서 실행됩니다.

**94.4% 통과율 · 입력 토큰 83% 감소 · 비용 58% 절감**
<sub>Kimi K3.1 Pro에서 36회의 실제 서브에이전트 실행을 기준으로 측정했습니다. <a href="#-벤치마크">벤치마크 보기 ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-한-줄-설치-및-시작"><img alt="지원 호스트" src="https://img.shields.io/badge/지원_호스트-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-벤치마크"><img alt="실측 데이터" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_입력_토큰-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="라이선스" src="https://img.shields.io/badge/라이선스-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · **한국어** · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero**는 코딩 에이전트의 서브에이전트에 단일 셸, 자체 메모리 관리 권한, 실시간 사용량 미터를 제공합니다. 메인 에이전트는 기존의 도구, 질문, 승인 절차를 그대로 유지합니다. 위임된 서브에이전트는 하나의 공유 TypeScript 코어(`@subzero/core`) 위에서 무인으로 실행됩니다.

- **메인 에이전트는 대화형으로 유지됩니다.** 평소의 대화 방식은 전혀 바뀌지 않습니다.
- **서브에이전트에는 도구가 하나만 주어집니다.** 모델이 타임아웃을 직접 선택하는 `bash(command, timeout_s, description)`입니다.
- **서브에이전트가 자신의 컨텍스트를 직접 편집합니다.** 각 하위 에이전트는 셸 명령으로 `transcript.json`을 정리합니다.
- **매 턴다 미터가 표시됩니다.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **호스트 샌드박스가 유지됩니다.** DSH `ctx.shell`과 Codex Seatbelt/Landlock을 그대로 상속받습니다.

> [!NOTE]
> Subzero는 프론티어 모델에서 가장 잘 작동합니다. 더 작은 모델에서는 기본 `auto` 정책이 호스트의 네이티브 서브에이전트를 그대로 사용합니다.

---

## 🚀 한 줄 설치 및 시작

Node.js `>=22.19.0`이 필요합니다. 아래에서 사용 중인 코딩 에이전트를 선택하세요.

### DeepSeek Harness

**데스크톱 / 웹 앱:** **Plugins → Add plugin**을 열고 아래 URL을 붙여넣은 다음 **Install**을 클릭하세요:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**또는 CLI 한 줄 설치:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**시작:** DeepSeek Harness를 열고(또는 `dsh web`을 실행하고) **새 세션**을 시작한 뒤, 에이전트에게 `subagent_freehand`로 작업을 위임해 달라고 요청하세요.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**시작:** `pi`를 실행하세요. 작업에 `subagent`를 사용하도록 요청하고, TUI에서 `Ctrl+O`를 눌러 서브에이전트 카드를 펼쳐보세요.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**시작:** `kimi`를 실행하세요(또는 열린 세션에서 `/reload` 입력). 환경 변수에 `SUBZERO_API_KEY`(또는 `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`)를 설정하세요. 내장 `Agent` 호출은 자동으로 `mcp__subzero__delegate`로 라우팅됩니다.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**시작:** `codex`를 실행하고 `/hooks`를 한 번 열어 Subzero의 `SessionStart` 훅을 승인하세요. 그런 다음 Codex에게 `mcp__subzero__delegate`로 작업을 위임해 달라고 요청하세요. 프로젝트 디렉터리는 자동으로 감지됩니다.

### 그다음 에이전트에게 요청하기

```text
실패하는 테스트 수정 작업을 서브에이전트에 위임해 주세요. 테스트 명령을 전달하고, 변경된 파일과 테스트 출력을 정리한 인계 문서를 요청해 주세요.
```

---

## 🧠 작동 방식

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| 호스트 | 도구 이름 | 표시되는 내용 |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | 최종 `[harness]` 미터가 포함된 서브에이전트 결과 |
| Pi | `subagent` | 실시간 상태, 비용 및 `Ctrl+O` 상세 정보를 보여주는 네이티브 TUI 카드 |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` 도구 행 (`Agent` 호출이 재라우팅됨) |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` 안에서의 네이티브 MCP 호출 |

---

## 📊 벤치마크

### 1. 실제 계측 실행 (Kimi K3.1 Pro)

DeepSeek Harness `0.2.2-rc.5` 내에서 `kth/kimi-k3.1-pro`(`reasoningEffort: high`)로 진행한 실제 서브에이전트 실행 36 회: 코딩/리서치 작업 6 개 × 교대 라운드 3 회 × 2 개 그룹. 두 그룹에는 바이트 단위까지 동일한 작업 프롬프트가 주어졌습니다. 원시 데이터와 스크립트는 [`bench/`](../../bench/README.md)에 있습니다.

| 지표 (그룹당 18 회 실행) | 네이티브 `spawn` | Subzero | 변화 |
| :--- | ---: | ---: | ---: |
| **검증기 통과율** | 15/18 (83.3%) | **17/18 (94.4%)** | 통과 실행 +2 회 |
| **평균 입력 토큰** (캐시 포함) | 122,563 | **21,144** | **-83%** (중앙값 -85%) |
| **평균 출력 토큰** | 3,677 | **2,333** | **-37%** |
| **작업당 평균 비용** (정가 기준) | $0.0956 | **$0.0400** | **-58%** |
| **평균 소요 시간** | 175.7s | **86.6s** | **-51%** |
| **작업당 평균 모델 호출 수** | 9.3 | **3.6** | **-61%** |

| 작업 | 네이티브 통과 | Subzero 통과 | 네이티브 입력 토큰 | Subzero 입력 토큰 | 네이티브 비용 | Subzero 비용 |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. 정적 접두사 오버헤드 (모델 호출 없음)

매 턴 작업 텍스트를 처리하기 전에 시스템 프롬프트와 도구 스키마 비용이 먼저 발생합니다. 이 추정치는 모델 호출이 전혀 필요 없습니다.

| 대상 | 턴당 전송되는 도구 수 | 정적 프롬프트 + 스키마 | 대략적인 토큰 수 |
| :--- | :---: | :---: | ---: |
| 네이티브 DSH 서브에이전트 | 34 | 감사된 Harness 접두사 ([출처](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208 단어 프롬프트 (1,268 자) + 752 자 스키마 = **2,020 자** | **~505** |

**한계.** 벤치마크 1은 1 개 모델과 1 개 호스트에서 독립적인 작업 6 개를 다룹니다(입력 토큰 범위: 네이티브 24.7k ~ 263.5k, Subzero 1.4k ~ 96.7k). `ledger-report`의 실패 4 건은 서브에이전트의 채팅 요약에는 일할 계산 동작이 언급되었지만 `REPORT.md` 파일에는 누락된 경우에 발생했으며, 검증기는 실행 전에 고정되었습니다. 벤치마크 2는 토큰당 약 4 자 기준의 문자 수 추정치이며, 토크나이저 측정값이 아닙니다.

---

## ❓ 자주 묻는 질문

<details>
<summary><strong>Subzero가 메인 에이전트를 변경하나요?</strong></summary>
아니요. 메인 에이전트는 기존의 도구, 프롬프트, 승인 흐름을 그대로 유지합니다. Subzero는 서브에이전트에 위임된 작업만 처리합니다.
</details>

<details>
<summary><strong>더 작은 모델에서도 작동하나요?</strong></summary>
작은 모델은 대개 구조화된 가드레일이 필요합니다. 기본 `auto` 정책은 하위 등급 모델을 호스트의 네이티브 서브에이전트로 다시 라우팅합니다. `policy: { mode: "always" }`로 이 동작을 재정의할 수 있습니다.
</details>

<details>
<summary><strong>트랜스크립트는 어디에 저장되나요?</strong></summary>
각 서브에이전트는 호스트 상태 디렉터리 또는 시스템 임시 디렉터리 아래의 독립된 격리 디렉터리에 기록합니다. Subzero는 저장소에 세션 파일을 쓰지 않으며, 어떠한 텔레메트리도 전송하지 않습니다.
</details>

<details>
<summary><strong>소스에서 직접 설치할 수도 있나요?</strong></summary>
네. 저장소를 클론하고 `pnpm install && pnpm -r build`를 실행한 다음, [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) 또는 [`packages/codex`](../../packages/codex/README.md)의 호스트별 가이드를 따르세요.
</details>

---

## 📚 링크 및 크레딧

- [벤치마크 방법론 및 원시 결과](../../bench/README.md)
- [기여 가이드](../../CONTRIBUTING.md) · [변경 이력](../../CHANGELOG.md)
- 설계 영감: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- [@qybaihe](https://github.com/qybaihe)의 다른 프로젝트: [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- 커뮤니티 파트너: [LINUX DO](https://linux.do/)

## 📄 라이선스

[MIT](../../LICENSE)

## 스타 히스토리

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
