<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**L'humain dans la boucle principale. Des subagents sur un shell unique.**
Des subagents à boucle minimale pour DeepSeek Harness, Pi, Kimi Code et OpenAI Codex, tous sur un cœur TypeScript partagé.

**94.4% de taux de réussite · 83% de tokens d'entrée en moins · 58% de coût en moins**
<sub>Mesuré sur Kimi K3.1 Pro sur 36 exécutions réelles de subagents. <a href="#-benchmarks">Voir les benchmarks ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-installation-et-démarrage-en-une-commande"><img alt="Hôtes pris en charge" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-benchmarks"><img alt="Mesuré" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="Licence" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · **Français** · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** offre aux subagents de votre agent de code un shell unique, le contrôle de leur propre mémoire et un compteur d'utilisation en temps réel. Votre agent principal conserve ses outils, ses questions et ses validations habituelles. Les subagents délégués s'exécutent sans supervision sur un cœur TypeScript partagé (`@subzero/core`).

- **L'agent principal reste interactif.** Rien ne change dans votre conversation habituelle.
- **Les subagents disposent d'un seul outil.** `bash(command, timeout_s, description)` avec des délais d'attente choisis par le modèle.
- **Les subagents modifient leur propre contexte.** Chaque subagent épure `transcript.json` à l'aide de commandes shell.
- **Chaque tour affiche un compteur.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Le bac à sable de l'hôte reste actif.** `ctx.shell` de DSH ainsi que Seatbelt/Landlock de Codex sont hérités.

> [!NOTE]
> Subzero donne les meilleurs résultats avec les modèles de pointe (frontier). Sur les modèles plus petits, la politique `auto` par défaut conserve le subagent natif de votre hôte.

---

## 🚀 Installation et démarrage en une commande

Nécessite Node.js `>=22.19.0`. Choisissez votre agent de code ci-dessous.

### DeepSeek Harness

**Application Desktop / Web :** ouvrez **Plugins → Add plugin**, collez cette URL et cliquez sur **Install** :

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Ou installation en une ligne via la CLI :**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Démarrage :** ouvrez DeepSeek Harness (ou lancez `dsh web`), démarrez une **nouvelle session** et demandez à l'agent de déléguer une tâche à `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Démarrage :** lancez `pi`. Demandez-lui d'utiliser `subagent` pour une tâche, puis appuyez sur `Ctrl+O` dans la TUI pour déplier la carte du subagent.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Démarrage :** lancez `kimi` (ou `/reload` dans une session ouverte). Définissez `SUBZERO_API_KEY` (ou `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) dans votre environnement. Les appels intégrés à `Agent` sont automatiquement redirigés vers `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Démarrage :** lancez `codex`, ouvrez `/hooks` une fois et approuvez le hook `SessionStart` de Subzero. Demandez ensuite à Codex de déléguer une tâche avec `mcp__subzero__delegate`. Le répertoire de votre projet est détecté automatiquement.

### Demandez ensuite à votre agent

```text
Délègue la correction des tests en échec à un subagent. Donne-lui la commande de test et demande un compte rendu listant les fichiers modifiés et la sortie des tests.
```

---

## 🧠 Fonctionnement

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Hôte | Nom de l'outil | Ce que vous voyez |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Résultat du subagent avec le compteur `[harness]` final |
| Pi | `subagent` | Carte TUI native avec statut en direct, coût et détails via `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Ligne d'outil `subzero: delegate` (appels `Agent` redirigés) |
| OpenAI Codex | `mcp__subzero__delegate` | Appel MCP natif à l'intérieur de `codex sandbox` |

---

## 📊 Benchmarks

### 1. Exécutions réelles mesurées (Kimi K3.1 Pro)

36 exécutions réelles de subagents sur `kth/kimi-k3.1-pro` (`reasoningEffort: high`) dans DeepSeek Harness `0.2.2-rc.5` : 6 tâches de code/recherche × 3 séries alternées × 2 groupes. Les deux groupes ont reçu des prompts de tâche identiques à l'octet près. Les données brutes et les scripts se trouvent dans [`bench/`](../../bench/README.md).

| Métrique (18 exécutions par groupe) | `spawn` natif | Subzero | Variation |
| :--- | ---: | ---: | ---: |
| **Taux de réussite au vérificateur** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 exécutions réussies |
| **Tokens d'entrée moyens** (cache inclus) | 122,563 | **21,144** | **-83%** (médiane -85%) |
| **Tokens de sortie moyens** | 3,677 | **2,333** | **-37%** |
| **Coût moyen par tâche** (tarifs publics) | $0.0956 | **$0.0400** | **-58%** |
| **Durée réelle moyenne** | 175.7s | **86.6s** | **-51%** |
| **Appels au modèle moyens par tâche** | 9.3 | **3.6** | **-61%** |

| Tâche | Réussite native | Réussite Subzero | Tokens entrée natifs | Tokens entrée Subzero | Coût natif | Coût Subzero |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Surcharge statique du préfixe (aucun appel au modèle)

Chaque tour paie le prompt système et les schémas d'outils avant même le texte de la tâche. Cette estimation ne nécessite aucun appel au modèle.

| Source | Outils envoyés à chaque tour | Prompt statique + schémas | Tokens approx. |
| :--- | :---: | :---: | ---: |
| Subagent DSH natif | 34 | Préfixe du harness audité ([source](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt de 208 mots (1,268 caractères) + schéma de 752 caractères = **2,020 caractères** | **~505** |

**Limites.** Le benchmark 1 porte sur 6 tâches autonomes, avec 1 modèle et 1 hôte (plage de tokens d'entrée : natif de 24.7k à 263.5k, Subzero de 1.4k à 96.7k). Les 4 échecs de `ledger-report` se sont produits lorsque le résumé dans le chat d'un subagent mentionnait un comportement de calcul au prorata absent de son fichier `REPORT.md` ; les vérificateurs ont été figés avant l'exécution. Le benchmark 2 est une estimation basée sur le nombre de caractères (~4 caractères/token), et non une mesure par tokeniseur.

---

## ❓ FAQ

<details>
<summary><strong>Subzero modifie-t-il mon agent principal ?</strong></summary>
Non. Votre agent principal conserve ses outils, ses prompts et son flux de validation existants. Subzero prend uniquement en charge les tâches déléguées à un subagent.
</details>

<details>
<summary><strong>Fonctionne-t-il avec des modèles plus petits ?</strong></summary>
Les modèles plus petits ont souvent besoin de garde-fous structurés. La politique `auto` par défaut renvoie les modèles de niveau inférieur vers le subagent natif de l'hôte. Vous pouvez contourner ce comportement avec `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Où sont stockées les transcriptions ?</strong></summary>
Chaque subagent écrit dans son propre répertoire isolé, sous le répertoire d'état de l'hôte ou le répertoire temporaire du système. Subzero n'écrit jamais de fichiers de session dans votre dépôt et n'envoie aucune télémétrie.
</details>

<details>
<summary><strong>Puis-je plutôt installer depuis les sources ?</strong></summary>
Oui. Clonez le dépôt, exécutez `pnpm install && pnpm -r build`, puis suivez le guide propre à votre hôte dans [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) ou [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Liens et crédits

- [Méthodologie des benchmarks et résultats bruts](../../bench/README.md)
- [Guide de contribution](../../CONTRIBUTING.md) · [Journal des modifications](../../CHANGELOG.md)
- Inspiration de conception : [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Autres projets de [@qybaihe](https://github.com/qybaihe) : [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Communauté partenaire : [LINUX DO](https://linux.do/)

## 📄 Licence

[MIT](../../LICENSE)

## Historique des étoiles

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Graphique de l'historique des étoiles de qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
