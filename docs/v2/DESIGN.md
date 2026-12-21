# Design System: VN.ITJobs v2.3 (`docs/v2/DESIGN.md`)

**Hướng thẩm mỹ đã chốt (v2.3 Playful Startup Craft):** **Playful Startup Craft Daylight Tri-Tone & Technical Mini-ATS** *(Nền sáng trong trẻo `#FFFFFF`/`#F8FAFC` phủ dải **Tri-Tone Daylight Mesh** dịu tươi của Emerald · Electric Sky · Warm Coral, Hero 2 cột lệch nhịp kèm chữ động + nét gạch highlight vẽ tay + sticker nghiêng tương tác, Bento Grid 4 ô đa sắc tương tác thật, lưới Job 2 cột, đồng bộ **100% `Plus Jakarta Sans` (`400–800`, `tabular-nums`)** + `JetBrains Mono` (`400–700` cho token kỹ thuật `⌘K`/`.ics`/slug), bộ **Custom Duotone Ink-Sticker SVGs** & **Tech Brand SVG Logos** chuẩn Figma / Notion / Cal.com, và lưới kiến trúc hairline `1px` cho JD & 3-Pane ATS)*.

**Chế độ không gian:** **Bright Kinetic Daylight Hero, Auth, Companies & Salary (`.vn-daylight-hero` + `.vn-daylight-mesh`) → Crisp Architectural Zinc Light (`#FAFAFA` / `#FFFFFF`)** với hệ màu **Tri-Tone Semantic** phân vai rõ ràng (không dùng nền đen caro đại trà, không phơi nút Pause lộ thiên trên băng chuyền — dừng mượt bằng `:hover`, `:focus-within` & `prefers-reduced-motion: reduce`; không lạm dụng `<Sparkles />` kiểu template AI).

---

## 1. Visual Direction & 5-Line Craft Floor

- **Product:** Nền tảng tuyển dụng IT minh bạch lương Gross/Net 2026, xác minh tên miền, đo SLA phản hồi 90 ngày và Mini-ATS 3 cột cho kỹ sư & doanh nghiệp công nghệ Việt Nam.
- **Character:** Sắc lẹm, giàu năng lượng kỹ sư, sinh động có kiểm soát (`engineered, tactile, kinetic`).
- **World:** Nền sáng **Playful Startup Craft Daylight** (`#FFFFFF` / `#F8FAFC`) phủ dải **Tri-Tone Daylight Mesh** dịu tươi (Emerald + Electric Sky + Warm Coral) chuyển tiếp mượt xuống bề mặt Architectural Zinc sáng sắc nét (`#FAFAFA`), avatar công ty đa sắc theo tên và tag kỹ năng phân nhóm rõ ràng.
- **Moments:** (1) **Playful Daylight Hero 2 cột lệch nhịp** (`.vn-daylight-hero`) với chữ động + nét gạch highlight vẽ tay + sticker nghiêng rAF parallax + Thanh Command Search, (2) **4-Tile Interactive Pastel Bento Grid** (slider Gross→Net 2026 thật, chọn lịch `.ics`, AI Copilot `⌘K`, Blind Scorecard), (3) **Dual-Row Horizontal Kinetic Marquee** (dừng mượt khi hover/focus) & **Auth Split-Screen Daylight** với 2 cột thẻ chạy dọc ngược chiều.
- **Signature:** Biểu tượng **Logo SVG độc bản `<BrandMark />`** (dấu nhắc kỹ sư `>_` + nút tín hiệu Emerald vẽ nét có hoạt ảnh khi vào trang/hover), phím tắt nổi 3D mảnh `⌘K`, thanh tiến trình chuyển trang gradient **Emerald → Sky → Coral** `2px` ở mép trên cùng, và hệ thẻ tín hiệu Tri-Tone rõ ràng.

**Kỷ luật chống AI-Slop tuyệt đối:** Cấm dải màu tím–xanh neon đại trà, cấm glow lòe loẹt mờ đục, cấm dùng emoji thay icon chức năng (`100%` `lucide-react` nét `1.75px` + `<BrandMark />` SVG), cấm nhồi thẻ lồng trong thẻ vô nghĩa, cấm giữ các ô KPI số `0` trống rỗng làm tụt mood khi mới launch.

---

## 2. Color Palette & Semantic Tokens (`src/app/globals.css`)

Mọi cặp chữ/nền đều bảo đảm tương phản tối thiểu **WCAG AA ≥ 4.5:1** cho chữ thường và **≥ 3:1** cho chữ lớn / icon tương tác.

### 2.1. Architectural Light Surfaces (Nội dung công khai, Tìm việc, JD, Candidate, 3-Pane ATS, Admin)
- **Architectural Zinc Canvas (`#FAFAFA`):** Nền canvas sáng tinh khiết, sắc lạnh và hiện đại hơn nền beige cũ (`#FAFAF8`).
- **Crisp Surface White (`#FFFFFF`):** Bề mặt thẻ Job, hộp bộ lọc, cột ATS, bảng dữ liệu và form Auth bên phải.
- **Zinc Subtle (`#F4F4F5`):** Nền hover nhẹ, pill kỹ năng trung tính, đầu bảng và nền khu đọc phụ.
- **Hairline Zinc Border (`#E4E4E7`):** Đường viền kiến trúc `1px` mảnh và sắc.
- **Strong Interactive Border (`#D4D4D8`):** Viền hover / input nghỉ.
- **Obsidian Primary Ink (`#09090B`):** Màu chữ chính (tương phản > 19:1 trên nền trắng).
- **Zinc Body Ink (`#3F3F46`):** Nội dung JD, tin nhắn chat, mô tả chi tiết.
- **Muted Metadata Zinc (`#52525B`):** Nhãn phụ, thời gian đăng, địa điểm, gợi ý form (tương phản > 7.2:1 trên `#FFFFFF` và > 6.5:1 trên `#F4F4F5`).

### 2.2. Playful Daylight Hero & Pastel Bento Surfaces (Hero Trang chủ, Cột trái Auth Split-Screen, CTA Band, Header `/salary` & `/companies`)
- **Daylight Canvas (`#FFFFFF` / `#F8FAFC`):** Nền sáng trong trẻo phủ dải ánh sáng **Tri-Tone Daylight Mesh** (`.vn-daylight-mesh`: Emerald góc trái-trên + Electric Sky góc phải-trên + Warm Coral điểm nhấn mờ dịu — tuyệt đối không dùng nền lưới đen caro).
- **Elevated Daylight Card (`#FFFFFF` + Hairline `#E4E4E7`):** Bề mặt thẻ nổi Hero, Command Search Bar và 4 ô Interactive Pastel Bento Grid với viền tint semantic (`Emerald #ECFDF5`, `Sky #E0F2FE`, `Coral #FFF7ED`, `Amber #FFFBEB`).
- **Dark Accent Components (`#09090B` / `#18181B`):** Chỉ dùng cục bộ cho `<BrandMark />`, nút hành động thứ cấp Monochrome Obsidian và keycap `⌘K` tương phản cao trên nền sáng.

### 2.3. Kinetic Tri-Tone Semantic Accents (Phá Đơn Sắc — Mỗi Màu Đúng 1 Vai Nghiệp Vụ)
> **Kỷ luật phân vai (Anti-Monochrome Rule):** Tuyệt đối KHÔNG dồn Signal Emerald cho cả 5 vai (CTA + Lương + Verified + SLA + Tech pill). Chia rõ 3 trụ màu hài hòa có đối nhiệt Lạnh–Ấm:

- **Trụ 1 — Signal Emerald (CTA Chính, Tiền Lương & Backend/DB):**
  - `#059669` trên nền sáng / `#10B981` & `#34D399` trên nền tối *(hover `#047857`, soft `#ECFDF5`, text-on-tint `#065F46`, on-primary `#FFFFFF`)*.
  - *Vai trò:* Nút CTA chính (`Đăng ký`, `Tìm việc`, `Ứng tuyển ngay`), mức lương công khai (`40 – 60 triệu`), trạng thái Live/Hired, nhóm kỹ năng Backend/Database (`Go`, `PostgreSQL`, `Redis`, `Java`).
- **Trụ 2 — Electric Sky (AI Copilot, Verified Trust, JD–CV Fit & Frontend/Remote):**
  - `#0284C7` (icon/border/button) · `#0369A1` / `#075985` (chữ nhỏ trên nền sáng & tint `#E0F2FE`, tương phản `≥ 5.9:1`) · `#38BDF8` trên nền tối (`10.1:1` trên `#0B101B`).
  - *Vai trò:* Badge **`Verified Domain`** (tách hẳn khỏi màu xanh lá của lương!), nút/drawer **Trợ lý AI (`⌘K`)**, chỉ số **JD–CV Fit AI**, pill **`Remote`**, nhóm kỹ năng Frontend/Mobile (`TypeScript`, `Next.js`, `React`, `React Native`).
- **Trụ 3 — Vibrant Coral-Orange (Năng lượng Gen Z, Cloud/DevOps, Hot/Offer & Đối nhiệt ấm):**
  - `#EA580C` (icon/border/accent) · `#C2410C` / `#9A3412` (chữ nhỏ trên nền sáng & tint `#FFF7ED`, tương phản `≥ 5.2:1`) · `#FB923C` trên nền tối (`8.7:1` trên `#0B101B`).
  - *Vai trò:* Điểm nhấn ấm phá đơn sắc trên Hero/Stage/Auth, trạng thái **Hot / Gấp / Hết hạn sớm**, nhóm kỹ năng **Cloud / DevOps / Infra** (`AWS`, `Docker`, `Kubernetes`, `Terraform`, `CI/CD`), điểm cuối thanh `<RouteProgressBar />`.
- **Hỗ trợ & Semantic Status:**
  - **Monochrome Obsidian Action (`#09090B` hover `#18181B`, chữ `#FFFFFF`):** Nút hành động thứ cấp tương phản cao trên nền sáng.
  - **Sunny Amber (`#D97706`, soft `#FFFBEB`, text `#92400E`, trên nền tối `#FBBF24`):** Đếm ngược Offer (`< 48h`), SLA trung bình, nhóm kỹ năng **AI / Data** (`Python AI`, `Kafka`), tin chờ duyệt, cảnh báo AI JD Linter.
  - **Critical Rose (`#DC2626`, soft `#FEF2F2`, text `#991B1B`):** Knockout không đạt, Rejected/Withdrawn, nút xóa/rút đơn, lỗi xác thực.
- **Deterministic Vibrant Company Monograms (`src/lib/brand-color.ts`):**
  - Khi công ty chưa có `logoUrl`, ô chữ cái `.h-12.w-12.rounded-[10px]` (`TL`, `SO`...) dùng hàm hash thuần theo `slug`/`name` ánh xạ vào **5 tông pastel sắc nét đạt WCAG AA ≥ 5.5:1** (`Emerald #ECFDF5/#065F46`, `Sky #E0F2FE/#075985`, `Coral #FFF7ED/#9A3412`, `Cobalt #EFF6FF/#1E40AF`, `Amber #FFFBEB/#92400E`) kèm viền tint mảnh — **xóa sạch ô xám chết** trên Job Feed & Danh bạ công ty.

### 2.4. Tailwind CSS v4 Token Blueprint (`src/app/globals.css`)
```css
@import "tailwindcss";

:root {
  /* Light Architectural Zinc Surfaces */
  --bg-canvas: #fafafa;
  --bg-surface: #ffffff;
  --bg-subtle: #f4f4f5;
  --border-default: #e4e4e7;
  --border-strong: #d4d4d8;

  /* Ink Hierarchy */
  --text-primary: #09090b;
  --text-secondary: #3f3f46;
  --text-muted: #52525b;

  /* Dark Accent Surface Tokens (BrandMark / Secondary Obsidian Controls) */
  --stage-bg: #0b101b;
  --stage-surface: #111827;
  --stage-elevated: #1a2234;
  --stage-border: rgba(255, 255, 255, 0.1);
  --stage-border-strong: rgba(255, 255, 255, 0.2);
  --stage-text: #fafafa;
  --stage-text-muted: #a1a1aa;

  /* Tri-Tone Brand Accents */
  /* 1. Signal Emerald (Primary CTA, Salary, Backend) */
  --accent-primary: #059669;
  --accent-primary-hover: #047857;
  --accent-primary-soft: #ecfdf5;
  --accent-signal: #10b981;
  --accent-signal-bright: #34d399;
  --on-primary: #ffffff;

  /* 2. Electric Sky (AI Copilot, Verified Domain, JD-CV Fit, Frontend/Remote) */
  --accent-sky: #0284c7;
  --accent-sky-hover: #0369a1;
  --accent-sky-soft: #e0f2fe;
  --accent-sky-text: #075985;
  --accent-sky-bright: #38bdf8;

  /* 3. Vibrant Coral-Orange (Gen Z Warmth, Cloud/DevOps, Hot/Urgent) */
  --accent-coral: #ea580c;
  --accent-coral-hover: #c2410c;
  --accent-coral-soft: #fff7ed;
  --accent-coral-text: #9a3412;
  --accent-coral-bright: #fb923c;

  /* Supporting Amber on Dark */
  --accent-amber-bright: #fbbf24;

  /* Semantic Status */
  --status-success: #059669;
  --status-success-soft: #ecfdf5;
  --status-success-text: #065f46;

  --status-warning: #d97706;
  --status-warning-soft: #fffbeb;
  --status-warning-text: #92400e;

  --status-danger: #dc2626;
  --status-danger-soft: #fef2f2;
  --status-danger-text: #991b1b;

  /* Physics-Based Spring Easing (Baseline Widely Available) */
  --ease-out-expo: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-spring: linear(
    0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017,
    1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%,
    1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%,
    0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1
  );
}
```

---

## 3. Typography Rules (Đã Kiểm Duyệt Dấu Tiếng Việt Trực Quan)

- **Unified Display, UI & Body Font — `Plus Jakarta Sans`** (`next/font/google`, `subsets: ["vietnamese", "latin"]`, weights `400`, `500`, `600`, `700`, `800`, CSS var `--font-jakarta` ánh xạ tới `--font-display` và `--font-sans`):
  - *Đã kiểm chứng trực quan với chuỗi dấu kép nặng* (`Kỹ sư Phần mềm — Lương 35–55 triệu Đã xác minh`): mọi dấu chồng `ỹ`, `ư`, `ầ`, `ề`, `ơ`, `ệ`, `Đ` tách bạch sắc nét từ `12px` đến Hero `H1` ở `400–800`, không lệch baseline, không fallback về font hệ thống.
  - Dùng thống nhất cho `H1`, `H2`, Brand Wordmark, UI controls, thẻ Job, nội dung JD dài (`leading-[1.6]`, `max-w-[68ch]`), form, 3-Pane ATS và Admin; kết hợp `font-variant-numeric: tabular-nums` cho mọi con số lương, `% khớp CV`, chỉ số SLA và đếm ngược Offer.
- **Technical & Token Font — `JetBrains Mono`** (`next/font/google`, `subsets: ["vietnamese", "latin"]`, weights `400`, `500`, `600`, `700`, CSS var `--font-jetbrains` ánh xạ tới `--font-mono`):
  - Chỉ dùng cho ký hiệu kỹ thuật (phím tắt `⌘K`, `.ics`, slug, mã digest, trạng thái kỹ thuật) — không lạm dụng vào đoạn văn thông thường.

### Type Scale
| Cấp độ | Font / Cỡ chữ / Line-height | Weight / Tracking | Vai trò sử dụng |
|---|---|---|---|
| **Hero Display H1** | `Plus Jakarta Sans` · `clamp(2.5rem, 5.2vw, 4.25rem)` / `1.08` | `800` / `-0.025em` | Tiêu đề chủ lực trên Playful Daylight Hero (`.vn-daylight-hero`) |
| **Section Display H2** | `Plus Jakarta Sans` · `28px–36px` / `1.16` | `700–800` / `-0.02em` | Tiêu đề khối lớn Trang chủ, Chi tiết Job, Công ty, `/salary` |
| **Workspace Title H2** | `Plus Jakarta Sans` · `22px–26px` / `1.25` | `700` / `-0.015em` | Tiêu đề trang Candidate / Workspace / Admin |
| **Card & Panel Title H3** | `Plus Jakarta Sans` · `16px–18px` / `1.35` | `600–700` / `-0.01em` | Tên vị trí trong `JobCard`, tiêu đề cột ATS |
| **Body Default** | `Plus Jakarta Sans` · `15px` / `1.6` | `400` / `0` | Mô tả JD, chat 1-1, ghi chú scorecard |
| **UI Dense / Controls** | `Plus Jakarta Sans` · `14px` / `1.45` | `400–600` / `0` | Input, nút bấm, filter bar, hàng danh sách ATS |
| **Metadata / Keycap** | `Plus Jakarta Sans` / `JetBrains Mono` · `12px–13px` / `1.35` | `500–600` / `0` | Tag kỹ năng, SLA, keycap `⌘K`, badge Verified *(không đặt chữ `< 13px` ở Hero)* |

---

## 4. Brand Identity & 5 Kinetic Motion Pillars (Chuyển Động Vui Mắt & Chuẩn Web 2026)

Toàn bộ hoạt ảnh chạy trên **GPU compositor (`transform`, `opacity`, `clip-path`)** — **tuyệt đối không** dùng `transition: all`, không animate `width`/`height`/`top`/`left`, không cài thư viện JS nặng (giữ PageSpeed Insights **98–100**).

### 4.1. Trụ cột 1 — Animated SVG Logo (`<BrandMark />`)
- **Thiết kế:** Biểu tượng hình học độc bản đặt trong khung bo góc vuông sắc `28×28` / `32×32` (nền Obsidian `#09090B` viền hairline trên nền sáng Daylight, hoặc nền `#18181B` viền Emerald mờ trên bề mặt tối): nét mũi tên terminal `>` màu trắng sắc nét kết hợp thanh gạch ngang `_` / nút tín hiệu màu **Signal Emerald (`#10B981`)**.
- **Hoạt ảnh:**
  - Khi load/vào trang: nét `>` vẽ mượt bằng `stroke-dashoffset` + chấm Emerald bật nảy nhẹ (`--ease-spring`, chỉ chạy 1 lần khi mount).
  - Khi hover: mũi tên trượt nhẹ sang phải (`translateX(1.5px)`) và nút Emerald nháy nhịp ngắn (tối đa 2 nhịp — tuyệt đối dưới ngưỡng WCAG 2.3.1 `< 3` lần/giây).
  - Dùng thống nhất trên `PublicShell`, `AuthLayout`, `WorkspaceShell`, `CandidateShell`, `AdminLayout`, `not-found.tsx`, `error.tsx` và `opengraph-image.tsx`.

### 4.2. Trụ cột 2 — Kinetic Horizontal & Vertical Ticker Banners *(Chuẩn WCAG 2.2.2)*
- **Banner chạy ngang 2 chiều ngược nhau (`<KineticMarquee />`) trên Trang chủ Daylight:**
  - *Hàng 1 (trái → phải, ~36s):* Tech Stack IT thực tế (`TypeScript`, `Next.js`, `Go`, `Rust`, `Kubernetes`, `PostgreSQL`, `Python AI`, `React Native`, `DevOps`...) với biểu tượng/dot **chia màu theo hệ sinh thái** *(Frontend/Mobile = Electric Sky `#0284C7`, Backend/DB = Signal Emerald `#059669`, Cloud/DevOps = Warm Coral `#EA580C`, Data/AI = Sunny Amber `#D97706`)*.
  - *Hàng 2 (phải → trái, ~42s):* Tín hiệu minh bạch & năng lực nền tảng chia sắc thái rõ ràng (`Công khai Lương Gross/Net 2026` Emerald, `Xác minh tên miền DNS` Sky, `AI JD–CV Fit` Sky, `3-Pane Mini-ATS` Coral, `Đo SLA phản hồi 90 ngày` Amber, `Blind Scorecard` Coral, `Chat 1-1 Realtime` Emerald, `1-Click Apply` Sky).
  - Dùng `mask-image: linear-gradient(to right, transparent, black 8%, black 92%, transparent)` để tan 2 đầu mượt mà *(focus indicator đặt trên phần tử cha không bị mask)*.
- **Banner chạy dọc 2 cột ngược chiều (`<AuthKineticStream />`) ở nửa trái Playful Daylight của `/auth/*`:**
  - 2 cột thẻ sản phẩm thu nhỏ trôi dọc ngược chiều nhau (`translate3d(0, -50%, 0)`) trên nền sáng `.vn-daylight-mesh`, phân màu rõ theo vai nghiệp vụ (**Emerald** cho lương & SLA, **Electric Sky** cho JD–CV Fit & Lịch phỏng vấn, **Warm Coral / Amber** cho Offer đếm ngược & Blind Scorecard), mờ dần 2 đầu trên/dưới bằng `mask-image`.
- **Kỷ luật tiếp cận bắt buộc (WCAG 2.2.2 Pause, Stop, Hide):**
  - Mọi banner tự chạy `> 5s` **BẮT BUỘC** tự tạm dừng mượt khi `:hover` hoặc `:focus-within`, và dừng tĩnh hoàn toàn khi `prefers-reduced-motion: reduce`.

### 4.3. Trụ cột 3 — Hoạt ảnh Đăng nhập & Auth Split-Screen (`/auth/*`)
- Bố cục 2 cột `lg:grid-cols-[1.12fr_1fr]` trên desktop (mobile xếp gọn header + form):
  - *Nửa trái (Playful Daylight `.vn-daylight-mesh`):* `<BrandMark />` + thông điệp ngắn sắc nét + `<AuthKineticStream />` 2 cột chạy dọc ngược chiều trên nền sáng trong trẻo.
  - *Nửa phải (Crisp White `#FFFFFF`):* Card form xuất hiện với nhịp **staggered reveal** mượt (`translateY(8px) → 0`), input focus viền Emerald sắc nét, nút submit có hiệu ứng nhấn tactile (`active:scale-[0.985]`) và **micro-shake ngang nhẹ** (`vn-shake`, `320ms`) khi sai mật khẩu hoặc mã 2FA.

### 4.4. Trụ cột 4 — Hoạt ảnh Chuyển trang (`<RouteProgressBar />` + Smooth Page Enter)
- **Top Tri-Tone Route Progress Bar (`<RouteProgressBar />` ở `RootLayout`):** Thanh `2px` gradient **Signal Emerald → Electric Sky → Warm Coral** (`#10B981 → #38BDF8 → #FB923C`) lướt ngang ở mép trên cùng mỗi khi người dùng bấm link nội bộ chuyển trang.
- **Smooth Page Enter (`src/app/template.tsx`):** Wrapper nhẹ tạo hiệu ứng `vn-page-enter` (`opacity` + `translateY(6px) → 0`, `220ms var(--ease-out-expo)`) chỉ kích hoạt bên trong `@media (prefers-reduced-motion: no-preference)` → không bao giờ kẹt `opacity: 0`. Không bật global `@view-transition { navigation: auto; }` vì gây `InvalidStateError` khi chuyển shell SPA trên Next.js App Router.

### 4.5. Trụ cột 5 — Playful Daylight Hero Interactive Bento & Scroll-Driven Reveals
- **Playful Daylight Hero & Interactive Bento trên Trang chủ (`.vn-daylight-hero` + `.vn-daylight-mesh`):**
  - Hero 2 cột lệch nhịp trên nền sáng `#FFFFFF`/`#F8FAFC` phủ dải Tri-Tone Daylight Mesh dịu tươi, kết hợp chữ động + nét gạch highlight vẽ tay + sticker nghiêng tương tác và **Bento Grid 4 ô đa sắc tương tác thật** (gắn nhãn rõ *"Trải nghiệm minh họa"*):
    1. **3-Pane Mini-ATS:** Xem thử giao diện duyệt CV, vòng tuyển dụng, Blind Scorecard và Chat 1-1 Realtime.
    2. **JD–CV Fit & SLA Minh bạch:** Xem thử thẻ Job có badge `Verified Domain`, chỉ số phản hồi 90 ngày và thanh phân tích khớp kỹ năng Must-have.
    3. **Lương Gross ↔ Net 2026 Tương tác:** Kéo slider mức lương thực tế (gọi trực tiếp hàm tính thuế 2026 thật của dự án!) để thấy số Net `tabular-nums` nhảy mượt ngay trên trang chủ.
  - Thanh gạch chân/pill tab trượt mượt bằng `--ease-spring`.
- **Scroll-Driven Reveals chuẩn 2026:** Dùng tiến bộ tăng cường CSS thuần bên trong `@media (prefers-reduced-motion: no-preference)` và `@supports ((animation-timeline: view()) and (animation-range: entry))` *(luôn đặt `animation-timeline` và `animation-range` SAU shorthand `animation`)* — trình duyệt cũ hoặc tắt chuyển động hiển thị tĩnh rõ 100%, không cần JS scroll listener.
- **Reduced Motion chuẩn mực (`modern-web-guidance`):** **Cấm** đặt `animation-duration: 0.01ms !important` toàn cục. Toàn bộ animation chuyển động không gian/chạy liên tục phải được bọc trong `@media (prefers-reduced-motion: no-preference)` hoặc hạ nhịp riêng từng lớp; giữ nguyên transition đổi màu `color`/`background-color`/`border-color` lành tính.

---

## 5. Layout Architecture & Component Polish

### 5.1. Public Flagship Layout (Trang chủ, `/search`, `/jobs/[slug]`, `/companies`, `/salary`)
- **Top Header (`PublicShell`):**
  - Toàn bộ site công khai dùng nền kính sáng sạch `bg-white/90 backdrop-blur-md border-b border-[var(--border-default)]` đồng bộ Playful Daylight từ `y = 0`.
  - Cụm nút **Trợ lý AI + keycap `⌘K`** nổi 3D mảnh; User menu đã đăng nhập bổ sung nút **Đăng xuất** trực tiếp.
- **Trang chủ (`/`):**
  1. **Playful Daylight Hero (`.vn-daylight-hero` + `.vn-daylight-mesh`):** Bố cục 2 cột lệch nhịp với H1 `Plus Jakarta Sans` (`PlayfulHeroHeadline` + nét gạch highlight vẽ tay), **Command Search Bar** (input từ khóa + chọn thành phố + nút `Tìm việc` Signal Emerald + quick chips có micro-SVG `Remote` / `TP.HCM` / `Hà Nội`), cột phải `<PlayfulHeroStage />` (thẻ nổi + 3 sticker nghiêng parallax), và **4-Tile Interactive Pastel Bento Grid** ngay bên dưới.
  2. **Dual-Row `<KineticMarquee />`:** Dải băng chạy ngang 2 chiều (Tech Brand SVG Logos & Cam kết minh bạch), tự tạm dừng mượt khi `:hover` / `:focus-within` / `prefers-reduced-motion: reduce` (không phơi nút Pause lộ thiên).
  3. **Live Jobs & Verified Companies (Nền Zinc Light `#FAFAFA`):**
     - Khi DB có tin thật (`activeJobsCount > 0`): hiển thị dải **Live Trust Strip** (số tin đang tuyển, công ty đã xác thực, SLA thực tế) + lưới **`JobCard`** 2 cột sắc nét + danh bạ công ty xác thực.
     - Khi DB mới launch (`0` tin): **ẩn hoàn toàn 3 ô KPI số `0`**; thay bằng khối **Dual-Track Launch** (2 thẻ sắc nét cho *Ứng viên tạo hồ sơ / nhận Job Alert* & *Doanh nghiệp mở Workspace ATS miễn phí*).
  4. **Daylight Bottom CTA Band:** Khối kêu gọi hành động sáng Tri-Tone kết trang trước Footer sáng gọn.
- **High-Signal `JobCard`:** Giữ nguyên cấu trúc 3 vùng và các invariant kiểm thử (`.h-12.w-12.rounded-[10px]`, `Verified Domain`, SLA 90d, tối đa 4 pill Must-have `+N`, lương `font-mono tabular-nums`), nâng cấp chiều sâu viền + bóng mảnh 2 lớp, avatar công ty tự sinh màu pastel tươi từ `src/lib/brand-color.ts` (không còn xám chết), badge **`Verified Domain`** dùng **Electric Sky** (`#E0F2FE`/`#075985`), tag kỹ năng có micro-dot màu theo category, mức lương **Signal Emerald**, và mũi tên chi tiết trượt nhẹ khi hover.

### 5.2. Technical Workspace Mode (Candidate, 3-Pane Mini-ATS, Admin — Wave 2)
- Đồng bộ toàn bộ token về hệ **Architectural Zinc (`#FAFAFA` / `#FFFFFF` / `#E4E4E7`) + Signal Emerald (`#059669`) + `<BrandMark />`**.
- **3-Pane Mini-ATS:** Sửa dứt điểm lỗi overlap thanh trên cùng giữa select chọn Job và nút `Pipeline & Cộng tác viên` bằng bố cục `flex-wrap`/`min-w-0` chuẩn; thay khung nền đen trống trong trình xem CV PDF bằng nền giấy kỹ thuật Zinc có khung loading/fallback sáng rõ; tinh gọn hiển thị slug workspace trong thanh điều hướng (giữ ngữ cảnh rõ ràng không thô kệch).
- **Admin Console:** Loại bỏ toàn bộ câu chữ nội bộ kỹ thuật (*"ghi nguyên tử vào PostgreSQL 16"*, *"Admin Console — VN.ITJobs v2"*), thay bằng ngôn ngữ quản trị sản phẩm gọn gàng, mật độ số liệu sắc nét.
- **2FA Setup (`two-factor-setup-card.tsx`):** Render trực tiếp **mã QR SVG quét được ngay** bên cạnh khóa nhập tay.

---

## 6. Verification & Accessibility Gate
- `html, body` dùng `overflow-x: clip` (tuyệt đối không tràn ngang ở `375px` / `390px` / `768px` / `1440px`).
- Toàn bộ banner tự chạy tạm dừng mượt khi `:hover` / `:focus-within` (WCAG 2.2.2) và tắt an toàn khi `prefers-reduced-motion: reduce`.
- Tương phản WCAG AA ≥ 4.5:1 trên toàn bộ bề mặt **Playful Daylight (`#FFFFFF`/`#F8FAFC`)** và **Architectural Zinc (`#FAFAFA`/`#FFFFFF`)**.
- Giữ nguyên tốc độ **PSI ≥ 95–100**, WAVE **0 Errors / 0 Contrast Errors**, và `100%` test unit + integration + E2E PASS.
