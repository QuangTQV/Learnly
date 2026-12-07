# 01 — Phân tích sản phẩm

> Trạng thái: Bản nháp v0.1 (2026-12-07). Các mục đánh dấu **[CẦN QUYẾT ĐỊNH]** cần chủ dự án chốt trước khi code.

## 1. Bài toán thật sự

Learnly là **marketplace hai phía** (gia sư ↔ phụ huynh/học sinh), có thêm công cụ quản lý lớp và AI. Bài toán khó nhất của marketplace gia sư không nằm ở công nghệ:

| Vấn đề | Vì sao khó | Hệ quả cho thiết kế |
|---|---|---|
| **Cold start (con gà – quả trứng)** | Không có gia sư thì phụ huynh không đến, và ngược lại | Ra mắt ở **1 thành phố, ít môn** trước; admin phải **ghép lớp thủ công** được (concierge matching) |
| **Niềm tin** | Phụ huynh để người lạ dạy con, nhiều khi tại nhà | Xác minh gia sư là tính năng cốt lõi, không phải "nice to have"; đánh giá chỉ từ người đã học thật |
| **Né nền tảng (disintermediation)** | Ghép xong là hai bên trao đổi số điện thoại rồi giao dịch riêng, nền tảng mất hoa hồng | Doanh thu MVP không được dựa hoàn toàn vào hoa hồng từng buổi; phải có lý do để **ở lại**: lịch học, nhật ký buổi học, báo cáo, bảo đảm đổi gia sư, thanh toán an toàn |
| **Chất lượng ghép** | Sai gia sư thì phụ huynh bỏ ngay sau 1–2 buổi | Có **buổi học thử**; theo dõi tỷ lệ học thử → học chính thức để đo chất lượng ghép |
| **Dữ liệu trẻ vị thành niên** | Nghị định 13/2023/NĐ-CP: dữ liệu trẻ em là dữ liệu nhạy cảm, cần sự đồng ý của cha mẹ | Tài khoản phụ huynh quản lý hồ sơ con; học sinh nhỏ tuổi không bắt buộc có tài khoản riêng |

**Kết luận PM:** Tạo giá trị trước hết bằng cách **ghép đúng và nhanh, cùng với niềm tin**. AI giúp ích khi đã có dữ liệu học tập thật (buổi học, bài tập, điểm), mà dữ liệu này chỉ có khi các luồng cốt lõi đã chạy. Vì vậy thứ tự MVP → quản lý lớp → AI là hợp lý.

## 2. Người dùng và nhu cầu cốt lõi (Jobs-to-be-done)

### Phụ huynh (người ra quyết định và người trả tiền)
- "Tôi cần tìm **nhanh** một gia sư **đáng tin** để con lấy lại gốc Toán / ôn thi vào 10, trong ngân sách X, vào tối thứ 3–5."
- "Tôi muốn biết con học có tiến bộ không, mà không phải hỏi gia sư mỗi tuần."
- Nỗi sợ: gia sư không đúng như hồ sơ, dạy không hiệu quả, mất tiền đặt cọc, không có ai để khiếu nại.

### Học sinh
- Tiểu học, THCS: thường không tự chọn gia sư, chỉ là người học.
- THPT, sinh viên, người đi làm (IELTS, lập trình…): tự tìm và tự trả tiền. **Người học trưởng thành chính là người giám hộ của chính mình** (mô hình dữ liệu phải hỗ trợ trường hợp này).

### Gia sư
- "Tôi muốn có thêm học viên phù hợp lịch và khu vực của mình, mà không phải trả phí nhận lớp cao cho trung tâm rồi bị hủy lớp."
- "Tôi muốn bớt thời gian soạn bài, ra đề, và báo cáo cho phụ huynh."
- Phân khúc: sinh viên (đông, giá rẻ, cần xây uy tín), giáo viên (uy tín cao, ít thời gian), chuyên gia/IELTS (giá cao).

### Admin / vận hành
- Duyệt hồ sơ gia sư nhanh, ghép tay các yêu cầu khó, xử lý báo cáo và khiếu nại, theo dõi sức khỏe marketplace.

## 3. Phạm vi MVP và lý do

| Tính năng | Trong MVP | Lý do |
|---|---|---|
| Đăng ký/đăng nhập (SĐT + mật khẩu, Google), phân quyền | ✅ | Nền tảng |
| Hồ sơ gia sư + xác minh (CCCD, bằng cấp/thẻ SV) có admin duyệt | ✅ | Niềm tin là cốt lõi |
| Hồ sơ học sinh do phụ huynh quản lý | ✅ | Bảo vệ dữ liệu trẻ em; 1 phụ huynh có nhiều con |
| Tìm kiếm & lọc gia sư (môn, lớp, học phí, hình thức, khu vực, đánh giá) | ✅ | |
| Đăng nhu cầu tìm gia sư | ✅ | Kênh chính cho phụ huynh "không biết chọn ai" |
| Đề xuất gia sư **dựa trên luật chấm điểm** (rule-based) kèm lý do | ✅ | Minh bạch, không tốn chi phí AI, đủ tốt khi dữ liệu còn ít |
| Gia sư ứng tuyển nhu cầu, phụ huynh mời gia sư, admin đề xuất tay | ✅ | 3 kênh ghép, quan trọng cho cold start |
| Buổi học thử → xác nhận lớp → lịch học định kỳ → các buổi học | ✅ | Luồng tạo giá trị và tạo doanh thu |
| Đánh dấu hoàn thành buổi học (gia sư) + xác nhận (phụ huynh) | ✅ | Dữ liệu thật cho đánh giá, báo cáo, AI sau này |
| Nhắn tin theo ngữ cảnh (nhu cầu / lớp) | ✅ | |
| Đánh giá đã xác thực (chỉ người đã học) | ✅ | |
| Báo cáo vi phạm + khiếu nại cơ bản | ✅ | Nguyên tắc "niềm tin và an toàn" |
| Thu **phí kết nối** qua cổng thanh toán (xem §4) | ✅ | Có doanh thu từ ngày đầu, độ phức tạp pháp lý thấp |
| Thông báo trong app + email | ✅ | |
| Dashboard admin | ✅ | |
| Thanh toán học phí trong app (giữ tiền, chi trả gia sư) | ❌ Giai đoạn 2 | Cần đối tác thanh toán và rà soát pháp lý |
| Bài tập, điểm số, báo cáo tiến độ | ❌ Giai đoạn 2 | Cần lớp học chạy thật trước |
| Thông báo Zalo ZNS / SMS hàng loạt | ❌ Giai đoạn 2 | Tốn phí theo tin |
| Mọi tính năng AI | ❌ Giai đoạn 3+ | Cần dữ liệu và luồng cốt lõi ổn định |
| Ứng dụng mobile native | ❌ | Web responsive (có thể làm PWA) là đủ cho MVP |
| Khóa học riêng của gia sư | ❌ Giai đoạn 4 | Mô hình kinh doanh khác hẳn, không phải trọng tâm |

## 4. Mô hình doanh thu theo giai đoạn

**Rủi ro pháp lý cần lưu ý:** Ở Việt Nam, việc **giữ tiền của bên thứ ba rồi chi trả lại** (escrow học phí) có thể thuộc phạm vi dịch vụ trung gian thanh toán, vốn cần giấy phép của NHNN (Nghị định 52/2024/NĐ-CP). Đề xuất: **MVP chỉ thu tiền của chính Learnly**, chưa giữ học phí hộ. **[CẦN QUYẾT ĐỊNH + tham vấn luật sư]**

| Giai đoạn | Nguồn thu | Người trả | Ghi chú |
|---|---|---|---|
| MVP | **Phí kết nối**: một khoản (ví dụ % học phí tháng đầu, có trần) thu khi lớp được xác nhận **sau buổi học thử thành công** | Gia sư | Thị trường VN đã quen mô hình "phí nhận lớp". Điểm khác biệt: chỉ thu **khi học thử thành công**, hoàn phí nếu lớp hủy sớm theo chính sách |
| 2 | Học phí qua app (qua đối tác có giấy phép, chia tiền tự động), hoa hồng thấp hơn phí kết nối | Phụ huynh (học phí), gia sư (hoa hồng) | Khuyến khích ở lại: bảo đảm hoàn tiền, đổi gia sư miễn phí, hóa đơn |
| 2 | **Tutor Premium**: ưu tiên hiển thị (có gắn nhãn), giảm phí kết nối, thống kê hồ sơ | Gia sư | |
| 3 | **Tutor AI Assistant** (giáo án, đề, chấm, tóm tắt buổi học) theo gói/quota | Gia sư | AI B2B có ROI dễ đo nhất (giờ tiết kiệm) |
| 3 | **AI Premium** cho học sinh (AI Tutor, luyện tập cá nhân hóa) theo quota | Phụ huynh | Giá phải lớn hơn chi phí AI trung bình/người dùng hoạt động × biên lợi nhuận mục tiêu |
| 3 | Báo cáo học tập nâng cao | Phụ huynh | |
| 4 | Khóa học riêng của gia sư (chia doanh thu) | Học viên | |

## 5. Chỉ số đo thành công

**North Star Metric: Số buổi học hoàn thành mỗi tuần qua Learnly.** Chỉ số này gộp được chất lượng ghép, khả năng giữ chân và mức độ né nền tảng (nếu hai bên giao dịch riêng, buổi học không còn được ghi nhận).

Chỉ số phễu (đo hàng tuần):
1. Nhu cầu được đăng → nhận ≥ 3 đề xuất/ứng tuyển trong 24h (**tốc độ ghép**)
2. Nhu cầu → buổi học thử được đặt (**tỷ lệ ghép**)
3. Học thử → lớp chính thức (**chất lượng ghép**, mục tiêu ≥ 60%)
4. Lớp còn hoạt động sau 4 và 8 tuần (**giữ chân**)
5. Gia sư được duyệt → nhận lớp đầu tiên trong 30 ngày (**kích hoạt phía cung**)
6. Thời gian duyệt hồ sơ gia sư (mục tiêu < 24h)
7. Số khiếu nại / 100 buổi học (**an toàn**)

## 6. Nguyên tắc an toàn và niềm tin (áp dụng xuyên suốt)

- **Ẩn thông tin liên hệ** (SĐT, địa chỉ chi tiết) cho đến khi buổi học thử được đặt. Chat phát hiện SĐT, link Zalo, email trước giai đoạn này: chỉ cảnh báo và ghi nhận, không chặn cứng.
- **Badge xác minh** hiển thị rõ từng loại: Danh tính / Bằng cấp / Thẻ sinh viên / Chứng chỉ.
- **Ảnh CCCD** lưu ở bucket riêng tư, mã hóa, mọi lượt xem đều ghi audit log, tự xóa ảnh sau khi duyệt N ngày (chỉ giữ kết quả xác minh). Thu thập dữ liệu tối thiểu.
- **Đánh giá**: chỉ người có buổi học đã hoàn thành mới được viết; gia sư được phản hồi công khai; điểm hiển thị dùng trung bình Bayes để chống hồ sơ có 1 đánh giá 5★ lên top.
- **Đồng ý của phụ huynh** khi tạo hồ sơ học sinh dưới 16 tuổi; có xuất và xóa dữ liệu theo yêu cầu.
- Chính sách hủy buổi, vắng mặt, hoàn phí kết nối: được viết thành **luật trong code** (state machine), không xử lý tùy tiện.

## 7. Câu hỏi mở cần chủ dự án quyết định

1. **Thị trường thí điểm**: Hà Nội hay TP.HCM? Môn và cấp lớp nào? (Đề xuất: Toán + Tiếng Anh, lớp 6–12 và IELTS.)
2. **Hình thức học**: online, offline hay cả hai ngay từ đầu? (Đề xuất: cả hai; offline là thị trường lớn ở VN, online giúp mở rộng phía cung.)
3. **Doanh thu MVP**: đồng ý mô hình phí kết nối do gia sư trả, thu sau buổi học thử thành công?
4. **Đội ngũ và thời gian**: bao nhiêu dev, mốc ra mắt mong muốn?
5. **Hạ tầng**: có yêu cầu lưu dữ liệu tại Việt Nam không (Nghị định 53/2022)? Điều này ảnh hưởng việc chọn cloud.
