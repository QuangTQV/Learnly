# 04 — Luồng nghiệp vụ

## Luồng 1 — Gia sư đăng ký và được xác minh

```
Đăng ký (SĐT + OTP) → chọn vai trò Gia sư → điền hồ sơ (draft)
  → thêm môn/cấp lớp/học phí, lịch rảnh, khu vực
  → upload CCCD (bắt buộc) + bằng cấp/thẻ SV (≥ 1)
  → Gửi duyệt  [draft → pending_review]
      Admin xem hàng đợi (cũ nhất trước, SLA 24h)
      ├─ Duyệt      → approved, gắn badge, xuất hiện trong tìm kiếm, gửi thông báo
      └─ Từ chối    → rejected + lý do cụ thể → gia sư sửa → gửi lại
  Sau khi duyệt: sửa thông tin cơ bản thì không phải duyệt lại; thêm hoặc sửa giấy tờ thì
  chỉ duyệt lại giấy tờ đó (badge cũ vẫn giữ trong lúc chờ).
  Vi phạm → suspended (ẩn khỏi tìm kiếm, khóa nhận lớp mới, lớp đang dạy vẫn giữ để admin xử lý).
```

Điều kiện để gửi duyệt: có avatar, bio ≥ 100 ký tự, ≥ 1 môn, ≥ 1 khung giờ rảnh, đã có giấy tờ danh tính.

## Luồng 2 — Phụ huynh đăng nhu cầu và được ghép

```
Phụ huynh tạo/chọn hồ sơ con → đăng nhu cầu (môn, lớp, mục tiêu, hình thức,
  khu vực, ngân sách, số buổi/tuần, khung giờ mong muốn)          [status: open, hết hạn sau 14 ngày]
  │
  ├─(ngay lập tức) Matching chấm điểm → hiển thị Top 5–10 gia sư kèm lý do đề xuất
  │     Phụ huynh "Mời" gia sư → application(origin=parent_invited, pending)
  │
  ├─(song song) Nhu cầu hiển thị cho các gia sư phù hợp (tên học sinh và địa chỉ chi tiết được ẩn)
  │     Gia sư "Ứng tuyển" kèm lời nhắn và học phí đề xuất → application(origin=tutor_applied)
  │
  └─(nếu sau 24h có < 3 ứng viên) Hàng đợi admin "nhu cầu cần hỗ trợ"
        Admin đề xuất tay → application(origin=admin_proposed)

Mỗi application tự động mở 1 hội thoại giữa phụ huynh và gia sư.
Phụ huynh "Chấp nhận" 1 application → chọn thời gian học thử (trong lịch rảnh của gia sư)
  → tạo engagement [trial_scheduled] + lesson_session(is_trial=true)
  → hiển thị liên hệ cho 2 bên (contact_revealed_at)
  → nhu cầu [matched]; các application còn lại → declined (có lời nhắn lịch sự tự động)
```

**Đặt trực tiếp từ trang hồ sơ:** phụ huynh điền form rút gọn, hệ thống tạo `learning_request` + `application(direct_booking)`, gia sư Chấp nhận/Từ chối trong 48h, nếu không phản hồi thì application tự hết hạn và hệ thống gợi ý gia sư khác.

## Luồng 3 — Học thử → lớp chính thức → thu phí kết nối

```
Buổi học thử diễn ra
  → Gia sư đánh dấu "Đã dạy" + ghi nhận xét đầu vào (trình độ, lỗ hổng kiến thức)
  → Phụ huynh nhận thông báo, chọn:
      ├─ "Tiếp tục học"  → engagement [active]
      │     → thiết lập lịch định kỳ (engagement_schedules)
      │     → tạo order phí kết nối cho gia sư (hạn thanh toán 72h)
      │     → job sinh lesson_sessions cho 4 tuần tới
      │     Gia sư chưa thanh toán đúng hạn → nhắc 2 lần → admin liên hệ, lớp không bị hủy tự động ở MVP
      │     (hạn chế: không nhận thêm lớp mới cho đến khi thanh toán)
      └─ "Không tiếp tục" + lý do → engagement [cancelled], không thu phí
            → mở lại nhu cầu [open] với 1 click, matching loại trừ gia sư vừa thử
  Phụ huynh không phản hồi sau 72h → nhắc 2 lần → admin liên hệ (không tự động coi là tiếp tục)
```

**Chính sách hoàn phí kết nối (cấu hình được):** nếu lớp kết thúc trong 2 tuần đầu vì lý do không phải lỗi gia sư (phụ huynh hủy, đã được xác minh), gia sư được hoàn tiền theo tỷ lệ. Nếu lớp kết thúc vì gia sư vi phạm thì không hoàn và gia sư có thể bị suspended.

## Luồng 4 — Vòng đời buổi học

```
scheduled ──(gia sư đánh dấu đã dạy + ghi nhật ký)──▶ completed
    │                                                    │
    │                              phụ huynh xác nhận ✓ hoặc tự xác nhận sau 48h
    │                              phụ huynh báo "Không diễn ra" ──▶ disputed → admin xử lý
    ├─(hủy ≥ 12h trước)──▶ cancelled (không tính lỗi)
    ├─(hủy < 12h trước)──▶ cancelled (ghi nhận hủy muộn, ảnh hưởng chỉ số tin cậy)
    ├─(đổi lịch)──▶ cancelled + tạo buổi mới (cả 2 bên đồng ý)
    └─(quá giờ 24h chưa ai cập nhật)──▶ nhắc gia sư; sau 72h ──▶ no_show? → admin xử lý
```

Nhắc lịch: 24h và 1h trước buổi học. Chỉ số tin cậy của gia sư gồm tỷ lệ hủy muộn và tỷ lệ vắng mặt; các chỉ số này ảnh hưởng thứ hạng matching.

## Luồng 5 — Nhắn tin

- Hội thoại chỉ tồn tại theo ngữ cảnh (application, engagement, hoặc hỗ trợ với admin). **Không có chức năng nhắn tin tự do cho người lạ**, để chặn spam và quấy rối trẻ em.
- Trước khi học thử, nếu phát hiện SĐT/Zalo/email trong tin nhắn: hiển thị cảnh báo "Liên hệ ngoài nền tảng sẽ không được Learnly bảo vệ", gắn cờ, không chặn.
- Có nút báo cáo tin nhắn và chặn người dùng. Admin chỉ xem được hội thoại khi có báo cáo hoặc khiếu nại liên quan (có audit log).
- Tài khoản học sinh dưới 16 tuổi (nếu có) không nhắn tin được với gia sư. Phụ huynh là người trao đổi.

## Luồng 6 — Đánh giá

- Được mở khi buổi học thử đã `completed` (đánh giá học thử), và nhắc lại sau buổi chính thức thứ 4.
- Một đánh giá cho mỗi lớp, sửa được trong 30 ngày. Gia sư được phản hồi 1 lần.
- Đánh giá ≤ 2★ hoặc chứa từ ngữ bị lọc → `pending_moderation`. Không ẩn đánh giá xấu chỉ vì xấu.
- Hiển thị điểm Bayes: `(C·m + Σrating) / (C + n)`, với m = trung bình toàn sàn, C = 5.

## Luồng 7 — Khiếu nại và báo cáo

```
Người dùng mở khiếu nại (từ lớp/buổi học) → admin nhận (SLA 48h)
  → xem dữ liệu: nhật ký buổi học, tin nhắn liên quan, lịch sử hủy
  → kết luận: hoàn phí, cảnh cáo, suspended, ẩn đánh giá, đóng
  → mọi hành động ghi audit_logs, thông báo cho các bên
```

## Luồng 8 — Matching (rule-based, MVP)

**Bước 1: Lọc cứng** (không đạt thì loại):
- `status = approved`, `is_accepting_students`
- Dạy đúng môn và cấp lớp (`tutor_subjects`)
- Hình thức tương thích; nếu offline thì khoảng cách ≤ `travel_radius_km` của gia sư
- Lịch rảnh giao với khung giờ mong muốn ≥ số buổi/tuần cần
- Học phí tối thiểu ≤ ngân sách tối đa × 1.2
- Không thuộc danh sách gia sư đã bị từ chối ở nhu cầu này

**Bước 2: Chấm điểm** (0–1 cho từng tiêu chí, trọng số cấu hình được, có `algorithm_version`):

| Tiêu chí | Trọng số ban đầu | Cách tính |
|---|---|---|
| Lịch phù hợp | 0.25 | tỷ lệ khung giờ mong muốn được phủ |
| Ngân sách | 0.20 | 1 nếu nằm trong khoảng, giảm tuyến tính khi vượt |
| Kinh nghiệm đúng cấp/mục tiêu | 0.15 | số năm + có khớp goal_tags |
| Uy tín | 0.15 | bayesian_rating, số buổi đã dạy |
| Khoảng cách (offline) | 0.10 | giảm theo km |
| Độ phản hồi và tin cậy | 0.10 | response_rate, tỷ lệ hủy muộn |
| Mức độ xác minh | 0.05 | số badge |

**Đa dạng hóa:** dành 1–2 vị trí trong top cho gia sư mới đã được duyệt (chưa có đánh giá) nhưng điểm cao ở các tiêu chí khác, để tránh chỉ người cũ nhận được lớp. Đây là điều kiện để phía cung phát triển.

**Bước 3: Lý do đề xuất** được sinh từ các tiêu chí đạt điểm cao bằng template, ví dụ: "Rảnh tối T3 và T5 đúng lịch bạn chọn · 3 năm dạy ôn thi vào 10 · Cách 2,4 km · 4,8★ (23 đánh giá)". Ở giai đoạn 3, AI sẽ viết lời giải thích tự nhiên hơn và xếp hạng lại dựa trên dữ liệu thật.

## Luồng 9 — Admin vận hành hàng ngày

Dashboard gồm:
1. **Hàng đợi việc cần làm**: hồ sơ chờ duyệt, nhu cầu thiếu ứng viên, khiếu nại mở, báo cáo vi phạm, đơn thanh toán quá hạn, buổi học bị treo.
2. **Chỉ số phễu** (xem 01 §5) theo tuần.
3. Quản lý người dùng (tìm kiếm, khóa/mở), gia sư, nhu cầu, lớp, đơn thanh toán, hoàn tiền.
4. Cấu hình: trọng số matching, quy tắc phí, danh mục môn/lớp.
