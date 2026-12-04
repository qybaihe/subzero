<div align="center">

<img src="../assets/logo.svg" alt="Subzero logo" width="96" />

# Subzero

**Con người trong vòng lặp chính. Subagent trên một shell duy nhất.**
Subagent vòng lặp tối giản cho DeepSeek Harness, Pi, Kimi Code và OpenAI Codex, tất cả chạy trên một lõi TypeScript dùng chung.

**94.4% tỷ lệ đạt · 83% ít token đầu vào hơn · 58% chi phí thấp hơn**
<sub>Đo trên Kimi K3.1 Pro qua 36 lần chạy subagent thực tế. <a href="#-kết-quả-đo-hiệu-năng">Xem kết quả đo ↓</a></sub>

<a href="https://github.com/qybaihe/subzero/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/qybaihe/subzero/ci.yml?branch=main&style=for-the-badge&label=CI" /></a>
<a href="#-cài-đặt--khởi-chạy-bằng-một-dòng-lệnh"><img alt="Host được hỗ trợ" src="https://img.shields.io/badge/Hosts-DSH_·_Pi_·_Kimi_·_Codex-0ea5e9?style=for-the-badge" /></a>
<a href="#-kết-quả-đo-hiệu-năng"><img alt="Đo lường thực tế" src="https://img.shields.io/badge/Kimi_K3.1_Pro--83%25_Input_Tokens-2563eb?style=for-the-badge" /></a>
<a href="../../LICENSE"><img alt="Giấy phép" src="https://img.shields.io/badge/License-MIT-38bdf8?style=for-the-badge" /></a>

</div>

[English](../../README.md) · [简体中文](README_zh.md) · [繁體中文](README_zh-TW.md) · [日本語](README_ja.md) · [한국어](README_ko.md) · [Türkçe](README_tr.md) · [Русский](README_ru.md) · **Tiếng Việt** · [ไทย](README_th.md) · [Deutsch](README_de.md) · [Español](README_es.md) · [Français](README_fr.md) · [Українська](README_uk.md) · [Polski](README_pl.md) · [Português (Brasil)](README_pt-BR.md) · [العربية](README_ar.md) · [فارسی](README_fa.md) · [Bahasa Indonesia](README_id.md) · [Italiano](README_it.md) · [Ελληνικά](README_el.md) · [മലയാളം](README_ml.md) · [Roman Urdu](README_ur-Latn.md) · [Română](README_ro.md)

<p align="center">
  <img src="../assets/subzero-banner.svg" alt="Subzero banner" width="100%" />
</p>

**Subzero** trao cho các subagent của coding agent một shell duy nhất, quyền tự quản lý bộ nhớ và một bộ đo mức sử dụng trực tiếp. Agent chính của bạn vẫn giữ nguyên các công cụ, câu hỏi và luồng phê duyệt quen thuộc. Các subagent được ủy quyền sẽ chạy tự động không cần giám sát trên một lõi TypeScript dùng chung (`@subzero/core`).

- **Agent chính vẫn tương tác.** Cuộc trò chuyện thông thường của bạn không hề thay đổi.
- **Subagent chỉ có một công cụ.** `bash(command, timeout_s, description)` với thởi gian chờ do chính mô hình lựa chọn.
- **Subagent tự chỉnh sửa ngữ cảnh.** Mỗi subagent con tự rút gọn `transcript.json` bằng các lệnh shell.
- **Mỗi lượt đều hiển thị bộ đo.** `[harness] turn N | context C | total in I (cached K) out O | $D | M min elapsed`.
- **Sandbox của host luôn được bật.** Subagent kế thừa `ctx.shell` của DSH và Seatbelt/Landlock của Codex.

> [!NOTE]
> Subzero hoạt động hiệu quả nhất với các mô hình tiên phong. Với các mô hình nhỏ hơn, chính sách `auto` mặc định sẽ giữ nguyên subagent gốc của host.

---

## 🚀 Cài đặt & khởi chạy bằng một dòng lệnh

Yêu cầu Node.js `>=22.19.0`. Chọn coding agent của bạn bên dưới.

### DeepSeek Harness

**Ứng dụng Desktop / Web:** mở **Plugins → Add plugin**, dán URL này vào rồi nhấn **Install**:

```text
https://github.com/qybaihe/subzero/releases/latest/download/subzero-dsh.tgz
```

**Hoặc cài đặt bằng một dòng lệnh CLI:**

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- dsh
```

**Bắt đầu:** mở DeepSeek Harness (hoặc chạy `dsh web`), tạo một **phiên mới** và yêu cầu agent ủy quyền một tác vụ cho `subagent_freehand`.

### Pi

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- pi
```

**Bắt đầu:** chạy `pi`. Yêu cầu nó dùng `subagent` cho một tác vụ, rồi nhấn `Ctrl+O` trong TUI để mở rộng thẻ subagent.

### Kimi Code

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- kimi
```

**Bắt đầu:** chạy `kimi` (hoặc `/reload` trong một phiên đang mở). Thiết lập `SUBZERO_API_KEY` (hoặc `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `DEEPSEEK_API_KEY` / `MOONSHOT_API_KEY`) trong biến môi trường của bạn. Các lệnh gọi `Agent` tích hợp sẵn sẽ tự động được chuyển hướng sang `mcp__subzero__delegate`.

### OpenAI Codex

```bash
curl -fsSL https://raw.githubusercontent.com/qybaihe/subzero/main/scripts/install.sh | bash -s -- codex
```

**Bắt đầu:** chạy `codex`, mở `/hooks` một lần và phê duyệt hook `SessionStart` của Subzero. Sau đó, yêu cầu Codex ủy quyền một tác vụ bằng `mcp__subzero__delegate`. Thư mục dự án của bạn sẽ được tự động nhận diện.

### Sau đó, hãy yêu cầu agent của bạn

```text
Ủy quyền việc sửa các test đang lỗi cho một subagent. Cung cấp cho nó lệnh chạy test và yêu cầu bàn giao kèm danh sách các tệp đã thay đổi cùng kết quả chạy test.
```

---

## 🧠 Cách hoạt động

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/subzero-architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../assets/subzero-architecture-light.svg" />
    <img src="../assets/subzero-architecture-light.svg" alt="Subzero waterline architecture diagram" width="100%" />
  </picture>
</p>

| Host | Tên công cụ | Những gì bạn thấy |
| :--- | :--- | :--- |
| DeepSeek Harness | `subagent_freehand` | Kết quả của subagent kèm bộ đo `[harness]` cuối cùng |
| Pi | `subagent` | Thẻ TUI gốc với trạng thái trực tiếp, chi phí và chi tiết khi nhấn `Ctrl+O` |
| Kimi Code | `mcp__subzero__delegate` | Dòng công cụ `subzero: delegate` (các lệnh gọi `Agent` được chuyển hướng) |
| OpenAI Codex | `mcp__subzero__delegate` | Lệnh gọi MCP gốc bên trong `codex sandbox` |

---

## 📊 Kết quả đo hiệu năng

### 1. Các lượt chạy thực tế có đo lường (Kimi K3.1 Pro)

36 lượt chạy subagent thực tế trên `kth/kimi-k3.1-pro` (`reasoningEffort: high`) bên trong DeepSeek Harness `0.2.2-rc.5`: 6 tác vụ lập trình/nghiên cứu × 3 vòng xen kẽ × 2 nhánh. Cả hai nhánh nhận được prompt tác vụ giống hệt nhau từng byte. Dữ liệu thô và script nằm trong [`bench/`](../../bench/README.md).

| Chỉ số (18 lượt chạy mỗi nhánh) | `spawn` gốc | Subzero | Thay đổi |
| :--- | ---: | ---: | ---: |
| **Tỷ lệ vượt qua bộ kiểm tra** | 15/18 (83.3%) | **17/18 (94.4%)** | +2 lượt đạt |
| **Token đầu vào trung bình** (gồm cache) | 122,563 | **21,144** | **-83%** (trung vị -85%) |
| **Token đầu ra trung bình** | 3,677 | **2,333** | **-37%** |
| **Chi phí trung bình mỗi tác vụ** (theo giá niêm yết) | $0.0956 | **$0.0400** | **-58%** |
| **Thởi gian thực tế trung bình** | 175.7s | **86.6s** | **-51%** |
| **Số lần gọi mô hình trung bình mỗi tác vụ** | 9.3 | **3.6** | **-61%** |

| Tác vụ | Đạt (gốc) | Đạt (Subzero) | Token vào (gốc) | Token vào (Subzero) | Chi phí (gốc) | Chi phí (Subzero) |
| :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `expr-parser` | 3/3 | 3/3 | 98,717 | **19,958** | $0.0705 | **$0.0370** |
| `csv-normalizer` | 3/3 | 3/3 | 104,732 | **12,116** | $0.0845 | **$0.0365** |
| `async-worker` | 3/3 | 3/3 | 240,464 | **44,150** | $0.1861 | **$0.0852** |
| `ledger-report` | 0/3 | **2/3** | 82,845 | **17,486** | $0.0712 | **$0.0348** |
| `log-triage` | 3/3 | 3/3 | 179,142 | **30,690** | $0.1369 | **$0.0418** |
| `slow-report` | 3/3 | 3/3 | 29,476 | **2,461** | $0.0245 | **$0.0048** |

### 2. Chi phí tĩnh của tiền tố hệ thống (không gọi mô hình)

Mỗi lượt đều phải trả chi phí cho system prompt và schema công cụ trước cả phần nội dung tác vụ. Ước tính này không cần gọi mô hình lần nào.

| Nguồn | Số công cụ gửi mỗi lượt | Prompt tĩnh + schema | Token ước tính |
| :--- | :---: | :---: | ---: |
| Subagent DSH gốc | 34 | Tiền tố harness đã kiểm toán ([nguồn](https://arxiv.org/abs/2612.02442)) | ~6,500 |
| **Subzero** | **1** (`bash`) | Prompt 208 từ (1,268 ký tự) + schema 752 ký tự = **2,020 ký tự** | **~505** |

**Giới hạn.** Bài đo 1 bao gồm 6 tác vụ độc lập trên 1 mô hình và 1 host (khoảng token đầu vào: gốc từ 24.7k đến 263.5k, Subzero từ 1.4k đến 96.7k). Cả 4 lần thất bại của `ledger-report` đều xảy ra khi phần tóm tắt trong chat của subagent đề cập đến cách tính giá theo tỷ lệ (proration) nhưng tệp `REPORT.md` lại bỏ sót; các bộ kiểm tra đã được đóng băng trước khi chạy. Bài đo 2 là ước tính dựa trên số ký tự với tỷ lệ ~4 ký tự/token, không phải phép đo bằng tokenizer.

---

## ❓ Câu hỏi thường gặp

<details>
<summary><strong>Subzero có thay đổi agent chính của tôi không?</strong></summary>
Không. Agent chính của bạn vẫn giữ nguyên các công cụ, prompt và luồng phê duyệt hiện có. Subzero chỉ xử lý các tác vụ được ủy quyền cho subagent.
</details>

<details>
<summary><strong>Công cụ này có hoạt động với các mô hình nhỏ hơn không?</strong></summary>
Các mô hình nhỏ hơn thường cần khung ràng buộc có cấu trúc. Chính sách `auto` mặc định sẽ chuyển các mô hình cấp thấp về subagent gốc của host. Bạn có thể ghi đè điều này bằng `policy: { mode: "always" }`.
</details>

<details>
<summary><strong>Bản ghi hội thoại (transcript) được lưu ở đâu?</strong></summary>
Mỗi subagent ghi dữ liệu vào thư mục riêng biệt của mình nằm trong thư mục trạng thái của host hoặc thư mục tạm của hệ thống. Subzero không bao giờ ghi tệp phiên vào kho mã nguồn của bạn và không gửi bất kỳ dữ liệu đo từ xa (telemetry) nào.
</details>

<details>
<summary><strong>Tôi có thể cài đặt từ mã nguồn không?</strong></summary>
Có. Hãy clone repo, chạy `pnpm install && pnpm -r build`, rồi làm theo hướng dẫn cho từng host trong [`packages/dsh`](../../packages/dsh/README.md), [`packages/pi`](../../packages/pi/README.md), [`packages/kimi`](../../packages/kimi/README.md) hoặc [`packages/codex`](../../packages/codex/README.md).
</details>

---

## 📚 Liên kết & ghi nhận

- [Phương pháp đo hiệu năng & kết quả thô](../../bench/README.md)
- [Hướng dẫn đóng góp](../../CONTRIBUTING.md) · [Nhật ký thay đổi](../../CHANGELOG.md)
- Cảm hứng thiết kế: [*The Bitter Lesson Comes to Agent Harnesses*](https://arxiv.org/abs/2612.02442) (Microsoft Research, MIT)
- Các dự án khác của [@qybaihe](https://github.com/qybaihe): [BLA](https://github.com/qybaihe/bla) · [BotArk](https://github.com/qybaihe/botark) · [mu (μ)](https://github.com/qybaihe/mu)
- Cộng đồng đối tác: [LINUX DO](https://linux.do/)

## 📄 Giấy phép

[MIT](../../LICENSE)

## Lịch sử Star

<a href="https://www.star-history.com/?repos=qybaihe%2Fsubzero&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
   <img alt="Biểu đồ lịch sử Star của qybaihe/subzero" src="https://api.star-history.com/chart?repos=qybaihe/subzero&type=date&legend=top-left" />
 </picture>
</a>
