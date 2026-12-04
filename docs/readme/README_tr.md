<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**İnsan ana döngüde kalır, alt ajanlar tek bir kabukta çalışır.**
DeepSeek Harness, Pi, Kimi Code ve OpenAI Codex için minimal döngülü alt ajanlar; hepsi tek bir paylaşılan TypeScript çekirdeği üzerinde çalışır.

**94.4% başarı oranı · 83% daha az girdi tokeni · 58% daha düşük maliyet**
<sub>Kimi K3.1 Pro üzerinde 36 gerçek alt ajan çalıştırmasıyla ölçülmüştür. <a href="#-kıyaslamalar">Kıyaslamalara bakın ↓</a></sub>

  <a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
  <a href="#-tek-satırla-kurulum-ve-başlatma"><img alt="Ana Ortamlar" src="https://img.shields.io/badge/Ana_Ortamlar-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
  <a href="#-kıyaslamalar"><img alt="Ölçülen" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Girdi_Token-2563eb?style=for-the-badge" /></a>
  <a href="../../LICENSE"><img alt="Lisans" src="https://img.shields.io/badge/Lisans-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · **Türkçe** · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero**, kodlama ajanınızın alt ajanlarına tek bir kabuk (shell), kendi belleklerini yönetme yetkisi ve canlı bir kullanım göstergesi sağlar. Ana ajanınız normal araçlarını, sorularını ve onaylarını korur. Görev devredilen alt ajanlar, paylaşılan tek bir TypeScript çekirdeği (`@subzero/core`) üzerinde insan müdahalesi olmadan çalışır.

- **Ana ajan etkileşimli kalır.** Normal sohbetinizde hiçbir şey değişmez.
- **Alt ajanlar tek bir araç alır.** Zaman aşımlarını modelin seçtiği `bash(command, timeout_s, description)`.
- **Alt ajanlar kendi bağlamlarını düzenler.** Her alt ajan, kabuk komutlarıyla `transcript.json` dosyasını budar.
- **Her turda bir gösterge görünür.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Ana ortamın sanal alanı (sandbox) açık kalır.** DSH `ctx.shell` ve Codex Seatbelt/Landlock miras alınır.

> [!NOTE]
> Subzero en iyi sonucu öncü (frontier) modellerle verir. Daha küçük modellerde, varsayılan `auto` politikası ana ortamınızın yerleşik alt ajanını kullanmaya devam eder.

---

## 🚀 Tek satırla kurulum ve başlatma

Node.js `>=22.19.0` gerektirir. Aşağıdan kodlama ajanınızı seçin.

### DeepSeek Harness

**Masaüstü / Web uygulaması:** **Plugins → Add plugin** menüsünü açın, bu URL'yi yapıştırın ve **Install** düğmesine tıklayın:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Veya tek satırlık CLI kurulumu:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Başlatma:** DeepSeek Harness'ı açın (veya `dsh web` çalıştırın), **yeni bir oturum** başlatın ve ajandan bir görevi `subagent_freehand` aracına devretmesini isteyin.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Başlatma:** `pi` çalıştırın. Bir görev için `subagent` kullanmasını isteyin ve alt ajan kartını genişletmek için TUI içinde `Ctrl+O` tuşlarına basın.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Başlatma:** `kimi` çalıştırın (veya açık bir oturumda `/reload` yazın). Ortam değişkenlerinizde `SUBZERO_API_KEY` (veya `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) değerini ayarlayın. Yerleşik `Agent` çağrıları otomatik olarak `mcp__subzero__delegate` aracına yönlendirilir.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Başlatma:** `codex` çalıştırın, `/hooks` menüsünü bir kez açın ve Subzero'nun `SessionStart` kancasını (hook) onaylayın. Ardından Codex'ten `mcp__subzero__delegate` ile bir görev devretmesini isteyin. Proje dizininiz otomatik olarak algılanır.

### Ardından ajanınıza sorun

```text
Başarısız olan testleri düzeltme görevini bir alt ajana devret. Test komutunu ona ver ve değiştirilen dosyalarla test çıktısını listeleyen bir devir teslim özeti iste.
```

---

## 🧠 Nasıl çalışır

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Ana Ortam | Araç adı | Gördükleriniz |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Son `[harness]` göstergesiyle birlikte alt ajan sonucu |
| Pi | `subagent` | Canlı durum, maliyet ve `Ctrl+O` detaylarıyla yerleşik TUI kartı |
| Kimi Code | `mcp__subzero__delegate` | `subzero: delegate` araç satırı (`Agent` çağrıları yeniden yönlendirilir) |
| OpenAI Codex | `mcp__subzero__delegate` | `codex sandbox` içinde yerleşik MCP çağrısı |

---

## 📊 Kıyaslamalar

### 1. Gerçek ölçümlü çalıştırmalar (Kimi K3.1 Pro)

DeepSeek Harness `0.2.2-rc.5` içinde `kth/kimi-k3.1-pro` (`reasoningEffort: high`) üzerinde 36 gerçek alt ajan çalıştırması: 6 kodlama/araştırma görevi × 3 dönüşümlü tur × 2 grup. Her iki gruba da bayt düzeyinde birebir aynı görev istemleri verildi. Ham veriler ve betikler [`bench/`](../../bench/README.md) dizinindedir.

| Metrik (grup başına 18 çalıştırma) | Yerleşik `spawn` | Subzero | Değişim |
| :--- | ---: | ---: | ---: |
| **Doğrulayıcı başarı oranı** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 başarılı çalıştırma |
| **Ortalama girdi token sayısı** (önbellek dahil) | 122,563 | **21,144** | **-83%** (medyan -85%) |
| **Ortalama çıktı token sayısı** | 3,677 | **2,333** | **-37%** |
| **Görev başına ortalama maliyet** (liste fiyatları) | $0.0956 | **$0.0400** | **-58%** |
| **Ortalama gerçek süre** | 175.7s | **86.6s** | **-51%** |
| **Görev başına ortalama model çağrısı** | 9.3 | **3.6** | **-61%** |

| Görev | Yerleşik başarı | Subzero başarı | Yerleşik girdi token | Subzero girdi token | Yerleşik maliyet | Subzero maliyet |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Statik ön ek yükü (model çağrısı yok)

Her tur, herhangi bir görev metninden önce sistem istemi ve araç şemalarının maliyetini öder. Bu tahmin sıfır model çağrısı gerektirir.

| Kaynak | Her turda gönderilen araç | Statik istem + şemalar | Yaklaşık token |
| :--- | :---: | :---: | ---: |
| Yerleşik DSH alt ajanı | 34 | Denetlenmiş Harness ön eki ([kaynak](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | 208 kelimelik istem (1,268 karakter) + 752 karakterlik şema = **2,020 karakter** | **~505** |

**Sınırlar.** Kıyaslama 1, 1 model ve 1 ana ortam üzerinde bağımsız 6 görevi kapsar (girdi token aralığı: yerleşik 24.7k ile 263.5k arası, Subzero 1.4k ile 96.7k arası). `ledger-report` görevindeki 4 başarısızlık, bir alt ajanın sohbet özetinde `REPORT.md` dosyasında atladığı oransal hesaplama davranışından bahsetmesiyle gerçekleşti; doğrulayıcılar çalıştırmadan önce dondurulmuştu. Kıyaslama 2, token başına ~4 karakter varsayımına dayanan bir karakter sayısı tahminidir, tokenizer ölçümü değildir.

---

## ❓ Sıkça Sorulan Sorular

<details>
<summary><strong>Subzero ana ajanımı değiştirir mi?</strong></summary>
Hayır. Ana ajanınız mevcut araçlarını, istemlerini ve onay akışını korur. Subzero yalnızca bir alt ajana devredilen görevleri üstlenir.
</details>

<details>
<summary><strong>Daha küçük modellerle çalışır mı?</strong></summary>
Küçük modeller genellikle yapılandırılmış korkuluklara ihtiyaç duyar. Varsayılan `auto` politikası, alt katman modelleri ana ortamın yerleşik alt ajanına geri yönlendirir. Bunu `policy: { mode: "always" }` ile geçersiz kılabilirsiniz.
</details>

<details>
<summary><strong>Konuşma kayıtları nerede saklanır?</strong></summary>
Her alt ajan, ana ortam durum dizini veya sistem geçici dizini altındaki kendi yalıtılmış dizinine yazar. Subzero asla deponuza oturum dosyaları yazmaz ve hiçbir telemetri göndermez.
</details>

<details>
<summary><strong>Kaynak koddan da kurabilir miyim?</strong></summary>
Evet. Depoyu klonlayın, `pnpm install && pnpm -r build` çalıştırın ve [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) veya [`packages/codex`](../../packages/codex/README.md) içindeki ana ortama özel kılavuzu izleyin.
</details>

---

## 📚 Bağlantılar ve kaynaklar

- [Kıyaslama metodolojisi ve ham sonuçlar](../../bench/README.md)
- [Katkıda bulunma kılavuzu](../../CONTRIBUTING.md) · [Değişiklik günlüğü](../../CHANGELOG.md)
- Tasarım ilhamı: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- [@qybaihe](https://github.com/qybaihe) tarafından geliştirilen diğer projeler: [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Topluluk ortağı: [LINUX DO](https://linux.do/)

## 📄 Lisans

[MIT](../../LICENSE)

## Yıldız geçmişi

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Star history chart for qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
