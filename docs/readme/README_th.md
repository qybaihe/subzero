<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**มนุษย์อยู่ในลูปหลัก ซับเอเจนต์ทำงานบน shell เดียว**
ซับเอเจนต์แบบลูปขั้นต่ำสำหรับ DeepSeek Harness, Pi, Kimi Code และ OpenAI Codex ทั้งหมดบน TypeScript core ตัวเดียวกัน

**อัตราการผ่าน 94.4% · ลด input token ลง 83% · ต้นทุนต่ำลง 58%**
<sub>วัดผลบน Kimi K3.1 Pro จากการรันซับเอเจนต์จริง 36 ครั้ง <a href="#-ผลการทดสอบประสิทธิภาพ">ดูผลการทดสอบ ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-ติดตั้งและเริ่มใช้งานด้วยคำสั่งเดียว"><img alt="โฮสต์ที่รองรับ" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-ผลการทดสอบประสิทธิภาพ"><img alt="ผลการวัดจริง" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="สัญญาอนุญาต" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · [Tiếng Việt](README_vi.md) · **ไทย** · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** มอบ shell เพียงหนึ่งเดียว ความสามารถในการจัดการหน่วยความจำของตัวเอง และตัววัดการใช้งานแบบเรียลไทม์ให้กับซับเอเจนต์ของเอเจนต์เขียนโค้ดของคุณ เอเจนต์หลักของคุณยังคงมีเครื่องมือ การถามคำถาม และการขออนุมัติตามปกติ ซับเอเจนต์ที่ได้รับมอบหมายจะทำงานอัตโนมัติโดยไม่ต้องมีผู้ควบคุมบน TypeScript core ตัวเดียวกัน (`@subzero/core`)

- **เอเจนต์หลักยังคงโต้ตอบได้** การสนทนาปกติของคุณไม่มีอะไรเปลี่ยนแปลง
- **ซับเอเจนต์มีเครื่องมือเพียงหนึ่งเดียว** `bash(command, timeout_s, description)` ที่ให้โมเดลเลือกค่า timeout ได้เอง
- **ซับเอเจนต์แก้ไขบริบทของตัวเองได้** ซับเอเจนต์แต่ละตัวตัดแต่ง `transcript.json` ด้วยคำสั่ง shell
- **ทุกเทิร์นแสดงตัววัดการใช้งาน** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`
- **แซนด์บ็อกซ์ของโฮสต์ยังคงเปิดอยู่** สืบทอด `ctx.shell` ของ DSH และ Seatbelt/Landlock ของ Codex

> [!NOTE]
> Subzero ทำงานได้ดีที่สุดกับโมเดลระดับแนวหน้า สำหรับโมเดลขนาดเล็ก นโยบาย `auto` เริ่มต้นจะยังคงใช้ซับเอเจนต์ดั้งเดิมของโฮสต์

---

## 🚀 ติดตั้งและเริ่มใช้งานด้วยคำสั่งเดียว

ต้องการ Node.js `>=22.19.0` เลือกเอเจนต์เขียนโค้ดของคุณด้านล่าง

### DeepSeek Harness

**แอปเดสก์ท็อป / เว็บ:** เปิด **Plugins → Add plugin** วาง URL นี้ แล้วคลิก **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**หรือติดตั้งผ่าน CLI ด้วยคำสั่งเดียว:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**เริ่มใช้งาน:** เปิด DeepSeek Harness (หรือรัน `dsh web`) เริ่ม**เซสชันใหม่** แล้วขอให้เอเจนต์มอบหมายงานให้ `subagent_freehand`

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**เริ่มใช้งาน:** รัน `pi` ขอให้ใช้ `subagent` สำหรับงานหนึ่ง แล้วกด `Ctrl+O` ใน TUI เพื่อขยายการ์ดซับเอเจนต์

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**เริ่มใช้งาน:** รัน `kimi` (หรือ `/reload` ในเซสชันที่เปิดอยู่) ตั้งค่า `SUBZERO_API_KEY` (หรือ `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) ในสภาพแวดล้อมของคุณ การเรียกใช้ `Agent` ในตัวจะถูกส่งต่อไปยัง `mcp__subzero__delegate` โดยอัตโนมัติ

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**เริ่มใช้งาน:** รัน `codex` เปิด `/hooks` หนึ่งครั้ง แล้วอนุมัติ hook `SessionStart` ของ Subzero จากนั้นขอให้ Codex มอบหมายงานด้วย `mcp__subzero__delegate` ระบบจะตรวจพบไดเรกทอรีโปรเจกต์ของคุณโดยอัตโนมัติ

### จากนั้นขอให้เอเจนต์ของคุณทำตามนี้

```text
มอบหมายให้ซับเอเจนต์แก้ไขเทสที่ล้มเหลว บอกคำสั่งรันเทสให้มัน และขอผลสรุปส่งมอบงานพร้อมรายการไฟล์ที่แก้ไขและผลลัพธ์การรันเทส
```

---

## 🧠 หลักการทำงาน

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| โฮสต์ | ชื่อเครื่องมือ | สิ่งที่คุณจะเห็น |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | ผลลัพธ์ของซับเอเจนต์พร้อมตัววัด `[harness]` สุดท้าย |
| Pi | `subagent` | การ์ด TUI ดั้งเดิมพร้อมสถานะเรียลไทม์ ค่าใช้จ่าย และรายละเอียดเมื่อกด `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | แถวเครื่องมือ `subzero: delegate` (การเรียกใช้ `Agent` ถูกส่งต่อ) |
| OpenAI Codex | `mcp__subzero__delegate` | การเรียกใช้ MCP ดั้งเดิมภายใน `codex sandbox` |

---

## 📊 ผลการทดสอบประสิทธิภาพ

### 1. การรันจริงพร้อมการวัดผล (Kimi K3.1 Pro)

การรันซับเอเจนต์จริง 36 ครั้งบน `kth/kimi-k3.1-pro` (`reasoningEffort: high`) ภายใน DeepSeek Harness `0.2.2-rc.5`: 6 งานเขียนโค้ด/วิจัย × 3 รอบสลับกัน × 2 กลุ่มทดสอบ ทั้งสองกลุ่มได้รับพรอมป์งานที่เหมือนกันทุกไบต์ ข้อมูลดิบและสคริปต์อยู่ใน [`bench/`](../../bench/README.md)

| ตัวชี้วัด (18 ครั้งต่อกลุ่ม) | `spawn` ดั้งเดิม | Subzero | การเปลี่ยนแปลง |
| :--- | ---: | ---: | ---: |
| **อัตราการผ่านของตัวตรวจสอบ** | 15/18 (83.3%) | **17/18 (94.4%)** | ผ่านเพิ่ม +2 ครั้ง |
| **โทเคนนำเข้าเฉลี่ย** (รวมแคช) | 122,563 | **21,144** | **-83%** (ค่ามัธยฐาน -85%) |
| **โทเคนส่งออกเฉลี่ย** | 3,677 | **2,333** | **-37%** |
| **ต้นทุนเฉลี่ยต่องาน** (ราคามาตรฐาน) | $0.0956 | **$0.0400** | **-58%** |
| **เวลาทำงานจริงเฉลี่ย** | 175.7s | **86.6s** | **-51%** |
| **จำนวนครั้งการเรียกโมเดลเฉลี่ยต่องาน** | 9.3 | **3.6** | **-61%** |

| งาน | ผ่าน (ดั้งเดิม) | ผ่าน (Subzero) | โทเคนนำเข้า (ดั้งเดิม) | โทเคนนำเข้า (Subzero) | ต้นทุน (ดั้งเดิม) | ต้นทุน (Subzero) |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. ค่าใช้จ่ายคงที่ของส่วนต้นพรอมป์ (ไม่มีการเรียกโมเดล)

ทุกเทิร์นต้องเสียโทเคนสำหรับ system prompt และสคีมาของเครื่องมือก่อนถึงเนื้อหางาน การประมาณการนี้ไม่ต้องเรียกใช้โมเดลเลย

| แหล่งที่มา | เครื่องมือที่ส่งในแต่ละเทิร์น | พรอมป์คงที่ + สคีมา | โทเคนโดยประมาณ |
| :--- | :---: | :---: | ---: |
| ซับเอเจนต์ DSH ดั้งเดิม | 34 | ส่วนต้นของ harness ที่ผ่านการตรวจสอบ ([แหล่งที่มา](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | พรอมป์ 208 คำ (1,268 ตัวอักษร) + สคีมา 752 ตัวอักษร = **2,020 ตัวอักษร** | **~505** |

**ข้อจำกัด** การทดสอบที่ 1 ครอบคลุม 6 งานที่เป็นอิสระต่อกันบน 1 โมเดลและ 1 โฮสต์ (ช่วงโทเคนนำเข้า: ดั้งเดิม 24.7k ถึง 263.5k, Subzero 1.4k ถึง 96.7k) ความล้มเหลวทั้ง 4 ครั้งของ `ledger-report` เกิดขึ้นเมื่อสรุปในแชทของซับเอเจนต์กล่าวถึงพฤติกรรมการคิดราคาตามสัดส่วน แต่ไฟล์ `REPORT.md` ไม่ได้ระบุไว้ โดยตัวตรวจสอบถูกตรึงค่าไว้ก่อนการรัน การทดสอบที่ 2 เป็นการประมาณการจากจำนวนตัวอักษรที่ประมาณ 4 ตัวอักษรต่อโทเคน ไม่ใช่การวัดด้วย tokenizer

---

## ❓ คำถามที่พบบ่อย

<details>
<summary><strong>Subzero เปลี่ยนแปลงเอเจนต์หลักของฉันหรือไม่</strong></summary>
ไม่ เอเจนต์หลักของคุณยังคงมีเครื่องมือ พรอมป์ และขั้นตอนการอนุมัติตามเดิม Subzero จัดการเฉพาะงานที่มอบหมายให้ซับเอเจนต์เท่านั้น
</details>

<details>
<summary><strong>ใช้งานกับโมเดลขนาดเล็กได้หรือไม่</strong></summary>
โมเดลขนาดเล็กมักต้องการกรอบควบคุมที่มีโครงสร้าง นโยบาย `auto` เริ่มต้นจะส่งโมเดลระดับล่างกลับไปใช้ซับเอเจนต์ดั้งเดิมของโฮสต์ คุณสามารถเขียนทับค่านี้ได้ด้วย `policy: { mode: "always" }`
</details>

<details>
<summary><strong>บันทึกการสนทนา (transcript) ถูกจัดเก็บไว้ที่ไหน</strong></summary>
ซับเอเจนต์แต่ละตัวจะเขียนข้อมูลลงในไดเรกทอรีแยกของตัวเองภายใต้ไดเรกทอรีสถานะของโฮสต์หรือไดเรกทอรีชั่วคราวของระบบ Subzero จะไม่เขียนไฟล์เซสชันลงในที่เก็บโค้ดของคุณ และไม่มีการส่งข้อมูลโทรมาตร (telemetry)
</details>

<details>
<summary><strong>ติดตั้งจากซอร์สโค้ดแทนได้หรือไม่</strong></summary>
ได้ ให้โคลน repo รัน `pnpm install && pnpm -r build` แล้วทำตามคู่มือสำหรับแต่ละโฮสต์ใน [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) หรือ [`packages/codex`](../../packages/codex/README.md)
</details>

---

## 📚 ลิงก์และเครดิต

- [วิธีการทดสอบประสิทธิภาพและผลลัพธ์ดิบ](../../bench/README.md)
- [คู่มือการมีส่วนร่วม](../../CONTRIBUTING.md) · [บันทึกการเปลี่ยนแปลง](../../CHANGELOG.md)
- แรงบันดาลใจในการออกแบบ: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- โปรเจกต์อื่นๆ โดย [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- ชุมชนพันธมิตร: [LINUX DO](https://linux.do/)

## 📄 สัญญาอนุญาต

[MIT](../../LICENSE)

## ประวัติ Star

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="กราฟประวัติ Star ของ qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
