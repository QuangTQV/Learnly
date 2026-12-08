# 05 — Kế hoạch triển khai theo giai đoạn

> **Trạng thái (12/2026):** đã code xong Giai đoạn 0 và toàn bộ Giai đoạn 1 (S1 đến S5). Kiểm thử tự động có 3 tầng, tất cả đều xanh: unit test, E2E API và E2E giao diện bằng Playwright. Đã có CI trên GitHub Actions, Docker image, file triển khai một máy chủ (`docker-compose.prod.yml` + Caddy HTTPS) và trang SEO môn × tỉnh kèm sitemap. Cố ý chưa làm, sẽ làm khi số liệu thí điểm cho thấy cần: đăng nhập Google (phụ huynh VN dùng SĐT là chính), Sentry (cần DSN; hiện có log của Nest và healthcheck), OpenAPI (web và API đã dùng chung zod schema).
>
> **Công cụ quản lý lớp (12/2026):** đã làm để giải bài toán cung–cầu ban đầu và giữ chân người dùng sau khi ghép lớp:
> - gia sư mời học sinh sẵn có;
> - học phí tháng với VietQR (không giữ tiền hộ);
> - lịch tổng và iCal;
> - nộp/chấm bài tập;
> - PWA và Web Push.
>
> Còn lại:
> - Zalo ZNS (cần Zalo OA được duyệt và có phí theo tin);
> - chương trình giới thiệu (nên làm sau thí điểm, khi đã đo được tỷ lệ giữ chân).
>
> **AI (12/2026):** đã làm sớm hơn kế hoạch phần 3.1, phần 3.2 và một phần 3.3:
> - 3.1: trợ lý gia sư (giáo án, phiếu bài tập, nhận xét buổi học, viết hồ sơ).
> - 3.2: báo cáo tiến bộ cho phụ huynh.
> - 3.3 (một phần): hiểu nhu cầu viết tự do để điền biểu mẫu tìm gia sư.
>
> Đã có LLM gateway với hạn mức, đếm chi phí và trần ngân sách. Còn lại:
> - AI Matching xếp hạng lại (cần dữ liệu từ thí điểm).
> - AI Tutor cho học sinh (3.4).
> - RAG theo SGK.
> - Bộ eval chất lượng theo môn: nên xây trước khi mở rộng, dựa trên tài liệu gia sư thật đã lưu.
>
> **Việc cần làm để bắt đầu Giai đoạn 1.5 (thí điểm):**
> 1. Đăng ký eSMS brandname và PayOS (hoặc mở tài khoản ngân hàng doanh nghiệp để nhận chuyển khoản).
> 2. Chuẩn bị S3/R2, SMTP và domain có HTTPS.
> 3. Luật sư rà soát điều khoản và chính sách bảo mật (bản nháp hiện có ở `/dieu-khoan` và `/chinh-sach-bao-mat`).
> 4. Triển khai: `docker compose -f docker-compose.prod.yml up -d --build` trên một VPS (hướng dẫn trong README).
> 5. Tuyển 30–50 gia sư Toán và Tiếng Anh đầu tiên, duyệt tay. Chỉ mở cho phụ huynh khi mỗi môn đã có đủ gia sư đã duyệt tại khu vực thí điểm.


Thời lượng ước tính cho đội **2–3 dev full-stack + 1 designer bán thời gian**. Sẽ điều chỉnh khi chốt quy mô đội.

## Giai đoạn 0 — Nền móng (1–2 tuần)
- Monorepo, Docker Compose (Postgres, Redis, MinIO, Mailpit), CI (lint, typecheck, test, build).
- Khung NestJS: config, error format, logging, outbox, worker, OpenAPI. Khung Next.js: layout responsive, design system cơ bản.
- Auth: đăng ký/đăng nhập SĐT + mật khẩu, OTP (provider thật ở staging, provider giả chỉ dùng cho dev/test), Google OAuth, refresh token, RBAC.
- Seed catalog thật: môn, cấp lớp, mục tiêu, 34 tỉnh thành và danh sách phường/xã.
- **Hoàn thành khi:** người dùng đăng ký và đăng nhập được trên staging với SĐT thật; CI xanh.

## Giai đoạn 1 — MVP marketplace (8–10 tuần)

| Sprint (2 tuần) | Nội dung | Tiêu chí hoàn thành |
|---|---|---|
| S1 | Hồ sơ gia sư (đủ trường, môn, lịch rảnh, khu vực), upload file, gửi duyệt; admin duyệt/từ chối, audit log | Gia sư thật hoàn tất hồ sơ, admin duyệt, badge hiển thị |
| S2 | Trang hồ sơ công khai (SSR, SEO), tìm kiếm và lọc; hồ sơ học sinh và đồng ý của phụ huynh; đăng nhu cầu | Tìm "toan lop 9" ra đúng gia sư đã duyệt; phụ huynh đăng nhu cầu thành công |
| S3 | Matching rule-based + lý do đề xuất; gia sư xem và ứng tuyển nhu cầu; phụ huynh mời; admin đề xuất tay; nhắn tin realtime | Luồng 2 chạy được từ đầu đến cuối |
| S4 | Học thử → lớp → lịch định kỳ → sinh buổi học → hoàn thành/xác nhận/hủy; nhắc lịch; thông báo in-app + email | Luồng 3–4 chạy được, có test cho state machine |
| S5 | Thanh toán phí kết nối (PayOS/VNPay sandbox → production), đánh giá, báo cáo/khiếu nại, dashboard admin (hàng đợi + phễu); kiểm thử bảo mật, E2E | Toàn bộ luồng E2E chạy được trên staging; thanh toán thật với số tiền nhỏ |

**Không làm trong giai đoạn 1:** thanh toán học phí, bài tập/điểm, AI, app native, Zalo ZNS.

## Giai đoạn 1.5 — Thí điểm có kiểm soát (4–6 tuần, song song sửa lỗi)
- Tuyển trực tiếp 50–100 gia sư ở 1 thành phố, 2 môn chính. Admin hỗ trợ ghép lớp thủ công.
- Đo các chỉ số phễu hàng tuần; phỏng vấn 10 phụ huynh và 10 gia sư.
- **Điều kiện sang giai đoạn tiếp theo:** tỷ lệ học thử → lớp ≥ 50%, ≥ 40% lớp còn hoạt động sau 8 tuần, gia sư sẵn sàng trả phí kết nối. Nếu chưa đạt thì sửa luồng cốt lõi trước, chưa thêm tính năng.

## Giai đoạn 2 — Quản lý lớp và giữ chân người dùng (8–10 tuần)
- **Thanh toán học phí trong app** qua đối tác có giấy phép (sau khi đã rà soát pháp lý), hóa đơn, bảo đảm hoàn tiền và đổi gia sư.
- Bài tập và điểm số theo buổi học, **dashboard tiến độ cho phụ huynh** (chưa dùng AI, dựa trên dữ liệu có cấu trúc).
- Báo cáo tháng gửi phụ huynh (template).
- Thông báo Zalo ZNS, web push / PWA.
- Tutor Premium (gói thành viên).
- Quản lý thu nhập cho gia sư.

## Giai đoạn 3 — AI (theo thứ tự ưu tiên ROI và mức rủi ro)

| Thứ tự | Tính năng | Vì sao làm ở thứ tự này | Đo hiệu quả bằng |
|---|---|---|---|
| 3.1 | **AI Assistant cho gia sư**: soạn giáo án, ra bài tập/đề theo cấp độ, tóm tắt buổi học từ ghi chú | Có người kiểm duyệt (gia sư) trước khi nội dung đến học sinh nên rủi ro thấp; ROI rõ (thời gian tiết kiệm); gia sư sẵn sàng trả tiền | Thời gian soạn bài, tỷ lệ dùng lại, chuyển đổi sang gói trả phí |
| 3.2 | **Báo cáo học tập AI cho phụ huynh**: từ nhật ký buổi học, bài tập, điểm → nhận xét dễ hiểu, điểm mạnh và điểm yếu | Dữ liệu đã có từ giai đoạn 2; tăng giữ chân phụ huynh | Tỷ lệ mở báo cáo, giữ chân lớp |
| 3.3 | **AI Matching**: xếp hạng lại dựa trên kết quả lịch sử (học thử → lớp), giải thích bằng ngôn ngữ tự nhiên, hiểu nhu cầu viết tự do | Cần dữ liệu từ `match_suggestions` | Tỷ lệ học thử → lớp (A/B test so với rule-based) |
| 3.4 | **AI Tutor cho học sinh**: hướng dẫn từng bước (mặc định gợi mở, không đưa đáp án ngay), bài tương tự, phân tích lỗi sai, kết nối với gia sư của học sinh | Rủi ro cao nhất (độ chính xác, an toàn cho trẻ vị thành niên), chi phí biến đổi lớn nên làm sau khi đã có hạ tầng quota và kiểm soát chi phí | Điểm bài tập, retention, chi phí/người dùng hoạt động |

Yêu cầu chung cho AI: LLM gateway (quota, đếm chi phí, chọn model theo tác vụ), RAG theo chương trình GDPT 2018, bộ đánh giá (eval) chất lượng câu trả lời theo môn trước khi phát hành, lọc nội dung cho trẻ vị thành niên, phụ huynh xem được lịch sử dùng AI của con.

## Giai đoạn 4 — Mở rộng
Khóa học riêng của gia sư, mở rộng thành phố/môn, ứng dụng mobile (dùng chung API), gói cho trung tâm gia sư.

## Rủi ro chính và cách giảm thiểu

| Rủi ro | Giảm thiểu |
|---|---|
| Không đủ gia sư hoặc phụ huynh lúc ra mắt | Thí điểm hẹp, tuyển trực tiếp, ghép tay, SEO trang hồ sơ và trang môn/khu vực |
| Né nền tảng | Thu phí kết nối ngay khi lớp hình thành; giá trị để ở lại (lịch, nhật ký, báo cáo, bảo đảm, uy tín đánh giá chỉ tích lũy được trên nền tảng) |
| Pháp lý thanh toán và dữ liệu | MVP chỉ thu tiền của chính Learnly; tham vấn luật trước giai đoạn 2; tuân thủ NĐ 13/2023 ngay từ thiết kế |
| Sự cố an toàn với trẻ em | Xác minh danh tính, chat theo ngữ cảnh, báo cáo nhanh, khóa tài khoản, SLA xử lý |
| Chi phí AI vượt doanh thu | Quota theo gói, model nhỏ cho tác vụ đơn giản, đo chi phí theo user và tính năng trước khi định giá |
| Làm quá nhiều tính năng | Mỗi giai đoạn có điều kiện chuyển tiếp dựa trên chỉ số, không dựa trên danh sách tính năng |

## Bước tiếp theo ngay
1. Chủ dự án trả lời các câu hỏi mở trong `01-phan-tich-san-pham.md` §7.
2. Chốt stack (đề xuất trong `02`).
3. ~~Bắt đầu Giai đoạn 0~~ — đã xong, xem trạng thái ở đầu tài liệu.
