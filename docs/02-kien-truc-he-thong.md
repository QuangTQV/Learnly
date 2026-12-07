# 02 — Kiến trúc hệ thống

> **Ghi chú triển khai (MVP đã code):** khi viết code, một số lựa chọn trong tài liệu này được đơn giản hóa cho giai đoạn thí điểm. Code là nguồn đúng.
>
> - **Không dùng Redis/BullMQ và Turborepo.** Job định kỳ chạy trong tiến trình **worker** riêng (`apps/api/src/worker.ts`, `@nestjs/schedule`). Chỉ được chạy đúng 1 instance worker. Rate limit và OTP lưu trong bộ nhớ hoặc Postgres. Cần Redis khi API chạy nhiều instance: thêm Socket.IO adapter và chuyển throttler sang Redis.
> - **Bảng `notifications` thay cho outbox.** Thông báo được ghi trong cùng transaction với nghiệp vụ. Worker gửi email cho các bản ghi có `emailed_at IS NULL`. Realtime đẩy qua Socket.IO tại `/api/socket.io`, xác thực bằng cookie. Web có polling 30 giây làm phương án dự phòng.
> - **Xác thực bằng session token mờ thay cho JWT.** Token nằm trong cookie httpOnly `learnly_session`, DB lưu bản băm sha256 trong `auth_sessions`, hạn 30 ngày gia hạn trượt. Đăng xuất và khóa tài khoản có hiệu lực ngay. Chưa có Google OAuth.
> - **Upload file đi qua API** (kiểm tra magic bytes, tối đa 5MB) thay cho presigned URL. Có 2 driver: `local` cho dev và `s3` (S3/R2) cho production. File giấy tờ xác minh chỉ chủ sở hữu hoặc admin xem được. Mỗi lần admin xem đều ghi audit log. File CCCD bị xóa 30 ngày sau khi duyệt.
> - **Khu vực dạy là danh sách phường/xã** (đơn vị hành chính 2 cấp, 34 tỉnh) thay cho lat/lng và bán kính. Cách này đơn giản, không cần geocoding và không lộ địa chỉ nhà.
> - **Tìm kiếm** dùng `normalizeVi` (bỏ dấu) trên cột `search_text` với index GIN `pg_trgm`, không cần extension `unaccent`.
> - **Thanh toán** có 2 driver: `manual` (VietQR quick-link, admin đối soát theo nội dung `LEARNLY <mã đơn>`) và `payos` (webhook có kiểm tra chữ ký, xử lý idempotent).
> - **Chưa có OpenAPI.** Web và API dùng chung zod schema trong `packages/shared`.
> - **Chốt cấu hình production:** khi `NODE_ENV=production`, API và worker không khởi động nếu còn cấu hình dev (OTP console, cookie không secure, số tài khoản giả...).


## 1. Quyết định kiến trúc chính

| Quyết định | Lựa chọn | Lý do / Phương án đã loại |
|---|---|---|
| Kiểu kiến trúc | **Modular monolith** | Đội nhỏ, domain còn thay đổi nhiều. Microservices thêm chi phí vận hành mà chưa mang lại lợi ích. Ranh giới module rõ ràng để có thể tách sau (ví dụ AI, messaging) |
| Ngôn ngữ | **TypeScript** toàn bộ | Một ngôn ngữ cho web và API, chia sẻ type và schema validate |
| Monorepo | pnpm workspaces + Turborepo | `apps/web`, `apps/api`, `packages/shared` |
| Frontend | **Next.js** (App Router), Tailwind CSS, shadcn/ui | SSR/SEO cho trang hồ sơ gia sư và trang môn/khu vực (kênh thu hút người dùng miễn phí quan trọng nhất), responsive, có thể làm PWA |
| Backend API | **NestJS** (REST + OpenAPI) | Có cấu trúc module, DI, guard phân quyền; OpenAPI dùng để sinh client cho web và mobile sau này |
| Database | **PostgreSQL 16** | Quan hệ phức tạp, transaction, exclusion constraint chống trùng lịch; `unaccent` + `pg_trgm` cho tìm kiếm tiếng Việt; `pgvector` cho AI sau này, không cần thêm DB mới |
| ORM | Prisma (SQL thuần cho query tìm kiếm/matching) | Migration rõ ràng, type-safe |
| Cache / Queue | **Redis** + BullMQ | OTP, rate limit, job nền (thông báo, sinh lịch, hết hạn nhu cầu), Socket.IO adapter |
| Realtime | Socket.IO (trong API) | Chat và thông báo; tin nhắn vẫn lưu trong Postgres |
| File | S3-compatible (Cloudflare R2 / AWS S3) | 2 bucket: `public` (avatar) và `private` (giấy tờ xác minh, dùng signed URL ngắn hạn) |
| Tìm kiếm | Postgres trước | Dưới ~50k gia sư thì Postgres đủ. Chỉ chuyển sang Meilisearch/Typesense khi số liệu đo được cho thấy cần |
| Thanh toán | PayOS / VNPay (QR, chuyển khoản) | Phổ biến tại VN, có webhook |
| Email | Resend / AWS SES | |
| Giám sát | Sentry, log JSON có cấu trúc, healthcheck | |
| Triển khai | Docker; giai đoạn đầu 1 cụm app + Postgres managed + Redis managed | **[CẦN QUYẾT ĐỊNH]** cloud trong nước hay Singapore (yêu cầu lưu dữ liệu) |

## 2. Sơ đồ tổng quan

```
             ┌──────────────────────────────┐
 Browser ───▶│  apps/web  (Next.js, SSR)     │
 (mobile/PC) │  - trang công khai (SEO)      │
             │  - app phụ huynh/gia sư/admin │
             └──────────────┬───────────────┘
                            │ REST (OpenAPI) + WebSocket
             ┌──────────────▼───────────────┐
             │  apps/api  (NestJS modular)   │
             │ ┌──────┐┌───────┐┌─────────┐ │      ┌──────────────┐
             │ │ auth ││tutors ││requests │ │─────▶│ PostgreSQL   │
             │ ├──────┤├───────┤├─────────┤ │      └──────────────┘
             │ │users ││verify ││matching │ │      ┌──────────────┐
             │ ├──────┤├───────┤├─────────┤ │─────▶│ Redis        │
             │ │catalog│search ││engagemt │ │      │ cache/queue  │
             │ ├──────┤├───────┤├─────────┤ │      └──────────────┘
             │ │msging││reviews││payments │ │      ┌──────────────┐
             │ ├──────┤├───────┤├─────────┤ │─────▶│ S3 / R2      │
             │ │notif ││ trust ││ admin   │ │      └──────────────┘
             │ └──────┘└───────┘└─────────┘ │
             │   outbox ─▶ BullMQ workers    │──▶ Email, PayOS/VNPay, (sau: Zalo ZNS, LLM)
             └──────────────────────────────┘
```

Worker chạy cùng codebase nhưng tách process (`api` và `worker`) để job nặng không ảnh hưởng thời gian phản hồi API.

## 3. Các module và trách nhiệm

| Module | Trách nhiệm | Phụ thuộc được phép |
|---|---|---|
| `auth` | Đăng ký, đăng nhập (SĐT/email + mật khẩu, Google), OTP, refresh token, phân quyền | users |
| `users` | Tài khoản, vai trò, hồ sơ học sinh, quan hệ giám hộ | catalog |
| `catalog` | Môn học, cấp lớp, mục tiêu học, đơn vị hành chính (tỉnh → phường/xã) | – |
| `tutors` | Hồ sơ gia sư, môn dạy, lịch rảnh, học phí, trạng thái công khai | catalog, files |
| `verification` | Giấy tờ xác minh, hàng đợi duyệt, badge | tutors, files |
| `search` | Tìm kiếm và lọc gia sư công khai | tutors (đọc) |
| `requests` | Nhu cầu tìm gia sư, ứng tuyển, lời mời | users, catalog |
| `matching` | Chấm điểm, xếp hạng và giải thích đề xuất | tutors (đọc), requests (đọc) |
| `engagements` | Lớp học, học thử, lịch định kỳ, buổi học, hủy và vắng mặt | requests, tutors |
| `messaging` | Hội thoại, tin nhắn, realtime, phát hiện thông tin liên hệ | – |
| `reviews` | Đánh giá, phản hồi, tính lại điểm | engagements (đọc) |
| `payments` | Đơn thu phí, giao dịch, webhook, hoàn tiền | engagements |
| `trust` | Báo cáo vi phạm, khiếu nại, khóa tài khoản | – |
| `notifications` | In-app, email, (sau: push/Zalo), tùy chọn nhận | – |
| `admin` | API cho dashboard admin, thống kê | đọc mọi module qua service public |
| `files` | Upload bằng presigned URL, quét loại file, quyền truy cập | – |
| `audit` | Ghi nhật ký hành động nhạy cảm | – |

**Quy tắc ranh giới:** module chỉ gọi service công khai (`*.service.ts` được export) của module khác, không truy cập trực tiếp bảng của module khác. Tác dụng phụ không đồng bộ (gửi thông báo, cập nhật điểm, đánh index) đi qua **domain event + transactional outbox**. Nhờ vậy event không bị mất khi DB commit thành công nhưng gửi queue thất bại.

## 4. Các quyết định kỹ thuật chi tiết

### Xác thực và phân quyền
- Access token JWT ngắn hạn (15 phút); refresh token dạng opaque được lưu hash trong DB, xoay vòng sau mỗi lần dùng, đặt trong cookie `httpOnly`, `Secure`, `SameSite=Lax`.
- RBAC theo vai trò (`PARENT`, `STUDENT`, `TUTOR`, `ADMIN`, `MODERATOR`, `SUPPORT`). Một user có thể có nhiều vai trò, ví dụ gia sư đồng thời là phụ huynh.
- **Phân quyền theo quyền sở hữu** (resource-level) kiểm tra ở tầng service: phụ huynh chỉ xem được hồ sơ con mình, gia sư chỉ xem được lớp của mình. Mỗi quy tắc đều có test.
- OTP qua SMS/Zalo tốn phí, nên có rate limit theo SĐT, IP và thiết bị.

### Tìm kiếm tiếng Việt
- Cột `search_text` dạng `unaccent(lower(...))` kèm index GIN `pg_trgm`, nên gõ "toan lop 9" vẫn khớp "Toán lớp 9".
- Lọc theo các cột có index: môn + cấp lớp (bảng `tutor_subjects`), học phí, hình thức, tỉnh, trạng thái duyệt.
- Khoảng cách: lưu `lat/lng` (cấp phường hoặc theo địa chỉ), tính bằng extension `earthdistance` (đủ dùng ở MVP, chưa cần PostGIS).
- **Đơn vị hành chính:** từ 1/7/2025, VN áp dụng mô hình 2 cấp (tỉnh → xã/phường, 34 tỉnh thành). Mô hình dữ liệu **không có cấp quận/huyện**. Bảng catalog có `version` để cập nhật khi có thay đổi.

### Lịch học và thời gian
- Lưu `timestamptz` (UTC), hiển thị theo `Asia/Ho_Chi_Minh`.
- Lịch rảnh và lịch định kỳ lưu theo tuần (`day_of_week`, `start_minute`, `end_minute`). Một job sinh trước các buổi học cụ thể cho 4 tuần tới.
- **Chống trùng lịch gia sư ở tầng DB:** exclusion constraint `EXCLUDE USING gist (tutor_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE status IN ('scheduled','completed')`.

### Tiền tệ và thanh toán
- Tiền lưu dạng `bigint` VND, không dùng float.
- Webhook có kiểm tra chữ ký, idempotent theo `provider_txn_id` (khóa unique). Trạng thái đơn chỉ đổi qua state machine.
- Có job đối soát hàng ngày với cổng thanh toán.

### Thông báo
- Các sự kiện (`request.created`, `application.received`, `session.reminder`, …) đi vào queue, rồi bộ định tuyến gửi theo tùy chọn của user: in-app luôn bật, email theo cấu hình.
- Nhắc buổi học trước 24h và 1h.

### Bảo mật
- Validate mọi input bằng schema (zod) dùng chung giữa web và API.
- Rate limit cho auth, chat, tạo nhu cầu.
- Upload: presigned URL, giới hạn MIME và kích thước, file xác minh không bao giờ public.
- Audit log cho: duyệt/từ chối gia sư, xem giấy tờ, khóa tài khoản, hoàn tiền, ẩn đánh giá.
- Soft delete cho user; có quy trình xóa dữ liệu thật theo yêu cầu.

### Kiểm thử
- Unit test: state machine (lớp, buổi học, đơn thanh toán), hàm chấm điểm matching, quy tắc phân quyền.
- Integration test: chạy với Postgres thật (Testcontainers), không mock DB.
- E2E (Playwright): các luồng chính, gồm đăng nhu cầu → ghép → học thử → xác nhận lớp → thanh toán phí (sandbox).
- CI (GitHub Actions): lint, typecheck, test, build cho mỗi PR.

## 5. AI

> **Đã triển khai:** module `ai` dùng Claude qua `@anthropic-ai/sdk`.
> - Gọi Messages API với structured output (zod → JSON Schema), kiểm tra `stop_reason` (refusal, max_tokens) trước khi đọc kết quả, và bật fallback phía server (`fallbacks: "default"`).
> - Mỗi lượt gọi được lưu vào bảng `ai_generations` (token, chi phí micro-USD, độ trễ, trạng thái). Bảng này phục vụ hạn mức theo ngày, trần ngân sách tháng, thư viện tài liệu của gia sư và báo cáo cho admin.
> - Mức `effort` chọn theo tác vụ: `high` cho phiếu bài tập (cần đáp án đúng), `medium` cho giáo án và báo cáo, `low` cho viết lại hoặc trích xuất.
> - Kiểm thử: E2E với provider giả lập (`test/ai.e2e-spec.ts`), test hợp đồng HTTP với SDK thật (`llm.spec.ts`), UI E2E qua server giả lập Anthropic.

Nguyên tắc thiết kế ban đầu (vẫn áp dụng):

Chưa xây dựng phần AI, nhưng cần đảm bảo không phải làm lại kiến trúc sau này:
- Lưu **nhật ký buổi học có cấu trúc** (nội dung đã dạy, bài tập, nhận xét). Đây là dữ liệu đầu vào cho Learning Analytics.
- Lưu `match_suggestions` kèm `score_breakdown` và kết quả thực tế (có học thử không, có thành lớp không). Đây là nhãn để cải thiện matching.
- Module `ai` sau này đi qua một **LLM gateway** nội bộ, chịu trách nhiệm: chọn model theo tác vụ (model nhỏ cho phân loại và tóm tắt, model mạnh cho giải bài), quota theo gói, đếm chi phí token cho từng user và tính năng, cache, lọc nội dung an toàn cho trẻ vị thành niên. Không gắn chặt vào một nhà cung cấp.
- `pgvector` cho embedding (ngân hàng câu hỏi, tài liệu theo chương trình GDPT 2018), nên không cần thêm vector DB riêng.

## 6. Cấu trúc thư mục dự kiến

```
learnly/
├── apps/
│   ├── web/                 # Next.js
│   │   └── src/app/
│   │       ├── (public)/    # trang chủ, tìm gia sư, hồ sơ gia sư (SSR/SEO)
│   │       ├── (parent)/    # nhu cầu, lớp học, tin nhắn
│   │       ├── (tutor)/     # hồ sơ, xác minh, lớp, lịch
│   │       └── admin/
│   └── api/                 # NestJS
│       ├── src/modules/<module>/
│       ├── src/common/      # guards, outbox, errors, pagination
│       ├── src/worker.ts    # entry cho BullMQ workers
│       └── prisma/
├── packages/
│   ├── shared/              # zod schemas, enums, state machines dùng chung
│   └── api-client/          # client sinh từ OpenAPI
├── docs/
├── docker-compose.yml       # postgres, redis, minio, mailpit cho dev
└── .github/workflows/
```
