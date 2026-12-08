# Learnly

Nền tảng kết nối gia sư với học sinh và phụ huynh. Bản MVP thí điểm hai môn Toán và Tiếng Anh, dạy cả online và tại nhà. Doanh thu đến từ phí kết nối. Các tính năng AI để sang giai đoạn 3.

## Chạy trên máy dev

Cần: Node 22+, pnpm 10, Docker.

```bash
pnpm install
pnpm dev:infra                 # Postgres 16 (cổng 5442) + Mailpit (SMTP 1025, giao diện http://localhost:8025)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm build:shared
pnpm db:migrate                # áp dụng migration
ADMIN_PHONE=0900000001 ADMIN_PASSWORD='Admin@12345' pnpm db:seed   # danh mục, 34 tỉnh / 3.321 phường xã, tài khoản admin đầu tiên

pnpm dev:api                   # http://localhost:4000/api
pnpm dev:worker                # job định kỳ: hết hạn, nhắc lịch, tự xác nhận buổi học, gửi email
pnpm dev:web                   # http://localhost:3000
```

- **Dữ liệu demo để tự thử:** khi API dev đang chạy, `pnpm --filter @learnly/api db:seed:demo` tạo gia sư đã duyệt (`0911000111`), phụ huynh vừa đặt học thử (`0922000222`), phụ huynh có lớp đang học, hóa đơn VietQR và bài tập chờ chấm (`0933000333`), cùng một link mời chưa ai nhận. Mật khẩu chung `Demo@1234`. Chạy lại an toàn; chỉ dành cho dev.
- **Dữ liệu lớn để đo thuật toán:**
  - `pnpm --filter @learnly/api db:seed:bulk` tạo 600 gia sư ở 5 tỉnh/thành và 400 nhu cầu trong 90 ngày, dùng đúng thuật toán đề xuất thật.
  - Script mô phỏng hành vi phụ huynh (mời, học thử, học tiếp) theo một mô hình độ hài lòng ẩn, rồi in độ chính xác xếp hạng so với xếp theo số sao và xếp ngẫu nhiên.
  - Đổi quy mô bằng `TUTORS=… REQUESTS=…`; xóa bằng `… db:seed:bulk -- --clean` (chỉ xóa tài khoản số `0399…`).
- Ở môi trường dev, OTP không được gửi qua SMS mà in ra log của API (dòng `[DEV SMS]`).
- Email do worker gửi vào Mailpit, xem tại http://localhost:8025.
- Giới hạn đăng nhập/đăng ký theo IP: mặc định 10 lần/phút, đổi bằng `AUTH_RATE_LIMIT_PER_MIN` (bộ test giao diện tự nâng lên).
- Nếu cổng 3000 đã có ứng dụng khác chiếm: chạy `pnpm --filter @learnly/web dev -p 3100` và đặt `APP_URL=http://localhost:3100` trong `apps/api/.env`.

## Kiểm thử

```bash
pnpm test                                # unit test: shared, chấm điểm matching, sinh lịch, chữ ký PayOS
pnpm --filter @learnly/api test:e2e      # E2E API: toàn bộ luồng nghiệp vụ trên database tạm (tự xóa sau khi chạy)
pnpm --filter @learnly/web test:ui       # E2E giao diện: Playwright trên trình duyệt thật, API + database tạm + server giả lập Anthropic
pnpm typecheck && pnpm build
```

Lần đầu chạy test giao diện cần cài trình duyệt: `pnpm --filter @learnly/web exec playwright install chromium`. Bộ này tự dựng API ở cổng 4100 và web ở cổng 3200, dùng database tạm, nên không đụng tới môi trường dev.

**E2E API** đi qua các bước sau, kèm kiểm tra phân quyền, việc lộ thông tin liên hệ và các job định kỳ:

1. Gia sư đăng ký và gửi hồ sơ; admin duyệt.
2. Phụ huynh tìm gia sư, đăng nhu cầu và nhận đề xuất matching.
3. Ứng tuyển hoặc mời, đặt lịch học thử, chốt lớp, tạo phí kết nối, thanh toán qua webhook.
4. Hoàn thành và xác nhận buổi học, đánh giá, khiếu nại.

**E2E giao diện** thao tác như người dùng thật:

1. Gia sư đăng ký và xác minh OTP.
2. Admin xác minh giấy tờ và duyệt hồ sơ.
3. Hồ sơ xuất hiện ở trang tìm kiếm, trang SEO và sitemap.
4. Phụ huynh đăng nhu cầu bằng form rút gọn (gõ tên con ngay trong form), mời gia sư; gia sư nhận lời; phụ huynh đặt lịch học thử; hai bên thấy số điện thoại của nhau.
5. Chat trong lớp có gửi ảnh; chat hỗ trợ giữa phụ huynh và admin.
6. Kiểm tra hiển thị trên điện thoại.

Bộ test giao diện luôn dùng AI giả lập (`AI_PROVIDER=anthropic` trỏ tới server giả), kể cả khi `.env` của bạn đang cấu hình Azure, nên không tốn phí AI thật.

CI (`.github/workflows/ci.yml`) chạy toàn bộ các bước trên và build Docker image cho mỗi push hoặc PR.

## Cấu trúc

```
packages/shared   zod schema, quy tắc giá, thời gian theo giờ VN, xử lý tiếng Việt; dùng chung cho API và web
apps/api          NestJS + Prisma: API (src/main.ts) và worker (src/worker.ts)
apps/web          Next.js App Router: trang công khai (SSR), khu phụ huynh, khu gia sư, khu admin
docs/             phân tích sản phẩm, kiến trúc, database, luồng nghiệp vụ, kế hoạch
```

## Đưa lên production

Cách nhanh nhất là một máy chủ (VPS) có Docker, trỏ domain về IP của máy:

```bash
cp .env.production.example .env.production      # điền giá trị thật
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Stack gồm Postgres, `migrate` (áp migration và seed danh mục, chạy lại mỗi lần deploy, an toàn với dữ liệu đã có), API, **đúng 1** worker, web và Caddy (tự lấy chứng chỉ HTTPS). Cần sao lưu volume `pgdata` (và `uploads` nếu dùng `STORAGE_DRIVER=local`).

Khi `NODE_ENV=production`, API và worker **từ chối khởi động** nếu cấu hình còn giá trị dành cho dev. Cần chuẩn bị:

1. **SMS OTP:** tài khoản eSMS và brandname đã đăng ký.
2. **Thanh toán:** chọn một trong hai cách.
   - Chuyển khoản VietQR, admin đối soát: điền tài khoản ngân hàng vào `BANK_*`.
   - PayOS: điền `PAYOS_*` và trỏ webhook tới `https://<domain>/api/payments/payos/webhook`.
3. **Gửi email:** SMTP (`SMTP_URL`).
4. **Lưu file:** khuyến nghị S3 hoặc Cloudflare R2 (`STORAGE_DRIVER=s3`).
5. **Pháp lý:** luật sư rà soát `/dieu-khoan` và `/chinh-sach-bao-mat` (hiện là bản nháp theo NĐ 13/2023).
6. **Google:** khai báo `https://<domain>/sitemap.xml` với Google Search Console.

## Tìm gia sư và đề xuất

**Form đăng nhu cầu rút gọn** (`/phu-huynh/dang-yeu-cau`), khoảng 1 phút, 5 câu: ai học + môn/lớp, học ở đâu, học buổi nào (bấm ngày T2–CN và buổi Sáng/Chiều/Tối), học phí (chọn một khoảng). Mô tả, mục tiêu, số buổi, giới tính gia sư, địa chỉ chi tiết nằm trong mục "Thêm chi tiết" (không bắt buộc). Chưa có hồ sơ học sinh thì gõ tên ngay trong form.

**Ô tìm kiếm hiểu câu tự nhiên** (`parseTutorQuery` trong `packages/shared/src/text.ts`). VD "cô giáo dạy toán lớp 9 ở Hà Nội dưới 200k" → Toán · Lớp 9 · Hà Nội · ≤ 200.000đ · Giáo viên.
- Nhận ra môn (cả "IELTS", "lập trình"…), lớp ("thi vào 10" → lớp 9), hình thức, 34 tỉnh/thành và tên gọi tắt ("HN", "Sài Gòn"), học phí, giáo viên/sinh viên.
- Chịu gõ sai một ký tự ("tona", "tieng ang"), nhưng không đoán bừa với tên người ("Nguyễn Văn Hòa" không thành môn Văn/Hóa).
- Phần chữ còn lại ("hình học không gian") chỉ dùng để xếp hạng, không loại kết quả. Không nhận ra gì (tìm theo tên) thì khớp mọi từ, rồi khớp gần đúng bằng trigram, rồi khớp một từ bất kỳ.
- Giao diện hiện "hiểu là: …" và điền sẵn các ô lọc; bộ lọc người dùng chọn tay luôn thắng.

**Xếp hạng "phù hợp nhất"** cộng các tín hiệu có trần: chất lượng (điểm sao Bayes, huy hiệu xác minh, số buổi đã dạy), độ gần nội dung với câu tìm, mức chuyên môn (đúng môn, dải lớp hẹp), tỉ lệ trả lời lời mời, trừ điểm hủy sát giờ và đang kín lớp.

**Đề xuất cho nhu cầu (matching `rules-v2`):** lịch rảnh thực (trừ lớp đang dạy), ngân sách, kinh nghiệm, uy tín, khoảng cách (cùng phường → cùng tỉnh), độ tin cậy, xác minh; giảm nhẹ gia sư đang có nhiều lời mời chờ. Admin xem phễu mời → học thử → học tiếp theo phiên bản thuật toán và theo thứ hạng ở `/admin/thuat-toan`. Chi tiết: [04 — Luồng nghiệp vụ](docs/04-luong-nghiep-vu.md), Luồng 8.

## Chat

- Chat trong lớp và sau khi ứng tuyển: gửi ảnh/tệp (tối đa 6 tệp mỗi tin, dán ảnh trực tiếp), trạng thái "Đã gửi / Đã xem", báo cáo tin nhắn.
- Thông báo tin chưa đọc: đẩy (push) sau 20 giây, tối đa 1 lần/phút mỗi cuộc trò chuyện; người chưa bật push nhận thông báo trong app và email sau 30 phút.
- **Chat với Learnly:** người dùng mở từ menu Tài khoản; admin trả lời ở `/admin/ho-tro` (cuộc chờ trả lời xếp lên đầu, admin được báo khi có tin mới), người dùng thấy tên "Hỗ trợ Learnly".

## Trên điện thoại

- Thanh điều hướng dưới đáy cho người đã đăng nhập; nút "Đặt học thử" ghim ở đáy trang hồ sơ gia sư.
- Ô nhập luôn ≥ 16px trên màn hình nhỏ để iPhone không tự phóng to; nút biểu tượng nhỏ có vùng bấm mở rộng (lớp `.tap`).
- Trang lớp chỉ hiện 3 buổi sắp tới và 3 buổi gần nhất, phần còn lại bấm "Xem thêm".

## Công cụ quản lý lớp cho gia sư

Nhóm tính năng này giúp gia sư có lý do dùng Learnly ngay cả khi sàn chưa có khách, và giúp hai bên tiếp tục dùng app sau khi đã ghép lớp xong.

| Tính năng | Mô tả | Ở đâu |
|---|---|---|
| **Mời học sinh đang dạy** | Gia sư tạo link mời và gửi phụ huynh qua Zalo. Phụ huynh đăng ký, đồng ý, và lớp được tạo ngay (không học thử, không phí kết nối). Lớp tự mời không được đánh giá công khai và không cộng vào số liệu trên hồ sơ, để tránh gia sư tự mời người quen nâng điểm. | `/gia-su-panel/moi-hoc-sinh` → `/moi/[mã]` |
| **Học phí tháng + VietQR** | Learnly tự tổng hợp các buổi cần tính tiền: buổi đã dạy và buổi học sinh vắng không báo; buổi phụ huynh hủy muộn do gia sư quyết định. Gia sư kiểm tra rồi gửi hóa đơn. Phụ huynh quét VietQR, tiền chuyển thẳng vào tài khoản gia sư; Learnly không giữ tiền nên không vướng giấy phép trung gian thanh toán. Hai bên bấm xác nhận. Hệ thống nhắc hóa đơn quá hạn, và ngày 1–5 hằng tháng nhắc gia sư lập hóa đơn. | Trang lớp (`#hoc-phi`), `/gia-su-panel/hoc-phi` |
| **Lịch tổng + iCal** | Xem lịch mọi lớp theo tuần. Link lịch riêng tư để đồng bộ Google Calendar hoặc lịch iPhone, đổi link được khi lỡ chia sẻ. | `/lich` |
| **Nộp và chấm bài tập** | Học sinh chụp ảnh bài làm theo buổi học hoặc phiếu bài tập rồi nộp. Gia sư chấm điểm, nhận xét, phụ huynh nhận thông báo. Ảnh chỉ gia sư và phụ huynh của lớp xem được. | Trang lớp (`#bai-tap`) |
| **Cài app + thông báo đẩy** | PWA cài lên màn hình chính, Web Push nhắc lịch, báo hóa đơn, bài tập (miễn phí, không cần app native). iPhone cần iOS 16.4+ và thêm vào màn hình chính. | `/tai-khoan`, lời nhắc ở trang lớp |

Bật thông báo đẩy: chạy `npx web-push generate-vapid-keys`, rồi đặt `VAPID_PUBLIC_KEY` và `VAPID_PRIVATE_KEY` cho API. Worker gửi thông báo mới mỗi 15 giây.

## Tính năng AI

Mặc định dùng Claude (`claude-opus-5-5`) qua một cổng gọi LLM duy nhất (`apps/api/src/modules/ai`). Có thể đổi nhà cung cấp: nghiệp vụ chỉ phụ thuộc interface `LlmProvider` (`llm.ts`), chỉ `anthropic.provider.ts` dùng SDK Anthropic. Thêm nhà cung cấp mới gồm 2 bước: viết một lớp `implements LlmProvider`, rồi đăng ký trong `providers.ts`. Sau đó chọn bằng `AI_PROVIDER` / `AI_MODEL`. Mỗi nhà cung cấp tự giữ bảng giá của mình; với model chưa có giá, chi phí được tính theo mức đắt nhất để trần ngân sách không bị đánh giá thấp. Lưu ý: prompt được tinh chỉnh cho Claude, nên đánh giá lại chất lượng trước khi đổi model.

Nhà cung cấp hiện có:
- `anthropic` (mặc định): cần `ANTHROPIC_API_KEY`.
- `azure-openai`: cần `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` và `AZURE_OPENAI_DEPLOYMENT`. Giá theo model đã deploy đặt qua `AZURE_OPENAI_PRICE_*`. Đặt `AZURE_OPENAI_REASONING_EFFORT=off` nếu deployment không phải model suy luận. Xem `apps/api/.env.example`. Cổng này lo structured output, tự chuyển sang model dự phòng khi model chính từ chối, đếm token, tính chi phí, giới hạn số lượt theo ngày và áp trần ngân sách tháng.

| Ai dùng | Tính năng | Ở đâu |
|---|---|---|
| Gia sư | **Soạn giáo án** cho một buổi dạy. Bám chương trình GDPT 2018, cá nhân hóa theo tình hình học tập và các buổi gần đây của học sinh | `/gia-su-panel/tro-ly-ai` |
| Gia sư | **Phiếu bài tập kèm đáp án và lời giải**. In được, gửi cho lớp; phụ huynh và học sinh chỉ thấy đề | `/gia-su-panel/tro-ly-ai`, trang lớp học |
| Gia sư | **Viết nhận xét buổi học** gửi phụ huynh, từ vài ghi chú nhanh | Hộp thoại "Ghi nhận buổi học" |
| Gia sư | **Viết tiêu đề và phần giới thiệu hồ sơ**. Không bịa thành tích, gợi ý thông tin nên bổ sung | `/gia-su-panel/ho-so` |
| Gia sư | **Tải CV lên, tự điền hồ sơ** (PDF, Word hoặc ảnh chụp): tiêu đề, giới thiệu, học vấn, kinh nghiệm, môn và lớp, khu vực, học phí gợi ý, giấy tờ nên tải để xác minh. File CV không được lưu; SĐT/email/link bị che trước khi gửi AI, câu nào trong kết quả còn thông tin liên hệ bị bỏ. Chỉ điền sẵn, gia sư bấm "Lưu tất cả" mới lưu. PDF được đọc trong một tiến trình con có giới hạn thời gian và bộ nhớ | `/gia-su-panel/ho-so` |
| Phụ huynh và gia sư | **Báo cáo tiến bộ**: tổng hợp từ nhận xét các buổi học. Chỉ tạo lại khi có buổi học mới, để không tốn phí thừa | Trang lớp học |
| Phụ huynh | **Mô tả nhu cầu bằng lời, AI điền sẵn biểu mẫu tìm gia sư** (môn, lớp, lịch, ngân sách). Mặc định thu gọn thành một dòng, bấm để mở | `/phu-huynh/dang-yeu-cau` |

**Bật AI:** đặt `ANTHROPIC_API_KEY` cho API, hoặc `AI_PROVIDER=azure-openai` cùng các biến `AZURE_OPENAI_*` ở trên. Chưa có key thì các tính năng AI tự ẩn hoặc báo chưa bật. Trần ngân sách và số lượt mỗi ngày cấu hình bằng `AI_MONTHLY_BUDGET_USD`, `AI_DAILY_LIMIT_TUTOR`, `AI_DAILY_LIMIT_OTHER`. Admin xem số lượt và chi phí ở trang tổng quan.

**Dữ liệu và an toàn:**
- Chỉ gửi tên gọi của học sinh, không gửi họ tên đầy đủ, số điện thoại hay địa chỉ.
- Dữ liệu người dùng được bọc trong thẻ XML để chống chèn chỉ dẫn (prompt injection).
- Đầu ra được kiểm tra lại trước khi dùng, ví dụ khung giờ sai, số tiền vô lý hay thông tin liên hệ lọt vào mô tả đều bị loại.
- Nội dung AI luôn có nhãn nhắc người dùng đọc lại.

**Chưa làm AI Tutor trả lời trực tiếp cho học sinh.** Lý do: rủi ro cao nhất (độ chính xác, an toàn cho trẻ vị thành niên). Hiện mọi nội dung AI đều qua gia sư hoặc phụ huynh trước khi tới học sinh.

## SEO và thu hút người dùng

- Có trang SSR cho từng gia sư (`/gia-su/<slug>`), cho từng môn (`/tim-gia-su/toan`) và cho từng cặp môn × tỉnh (`/tim-gia-su/toan/ha-noi`).
- Trang môn × tỉnh có số lượng gia sư thật, khoảng học phí thật, JSON-LD, canonical và liên kết sang các tỉnh khác.
- Trang chưa có gia sư vẫn hướng dẫn phụ huynh đăng nhu cầu, nhưng được gắn `noindex` và không đưa vào sitemap, để tránh trang mỏng nội dung.
- `sitemap.xml` sinh tự động từ dữ liệu thật; `robots.txt` chặn các khu vực cần đăng nhập.

## Tài liệu thiết kế

| Tài liệu | Nội dung |
|---|---|
| [01 — Phân tích sản phẩm](docs/01-phan-tich-san-pham.md) | Bài toán, người dùng, phạm vi MVP, mô hình doanh thu, chỉ số |
| [02 — Kiến trúc hệ thống](docs/02-kien-truc-he-thong.md) | Stack, modular monolith, bảo mật, chuẩn bị cho AI |
| [03 — Thiết kế database](docs/03-thiet-ke-database.md) | Schema và các ràng buộc nghiệp vụ ở tầng DB |
| [04 — Luồng nghiệp vụ](docs/04-luong-nghiep-vu.md) | Xác minh, ghép nối, học thử, buổi học, chat, đánh giá, khiếu nại, matching |
| [05 — Kế hoạch triển khai](docs/05-ke-hoach-trien-khai.md) | Lộ trình theo giai đoạn, rủi ro, trạng thái hiện tại |

**Trạng thái:** đã xong Giai đoạn 0 và Giai đoạn 1 (MVP marketplace), có kiểm thử tự động ở 3 tầng, CI và Docker. Để chạy thật chỉ còn cần tài khoản của các nhà cung cấp và máy chủ (xem mục *Đưa lên production* ở trên).
