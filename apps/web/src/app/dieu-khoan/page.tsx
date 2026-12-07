import { Container } from '@/components/ui';
import { CONNECTION_FEE } from '@learnly/shared';

export const metadata = { title: 'Điều khoản sử dụng' };

export default function Terms() {
  return (
    <Container className="max-w-3xl py-10">
      <article className="card space-y-4 p-6 leading-relaxed text-slate-700 sm:p-10">
        <h1 className="text-2xl font-bold text-slate-900">Điều khoản sử dụng Learnly</h1>
        <p className="text-sm text-slate-500">Bản dự thảo — cần được rà soát pháp lý trước khi vận hành chính thức.</p>
        <h2 className="text-lg font-semibold text-slate-900">1. Vai trò của Learnly</h2>
        <p>Learnly là nền tảng kết nối phụ huynh/học viên với gia sư độc lập. Learnly xác minh danh tính và bằng cấp của gia sư, cung cấp công cụ đặt lịch, nhắn tin, theo dõi buổi học và tiếp nhận khiếu nại. Gia sư không phải là nhân viên của Learnly.</p>
        <h2 className="text-lg font-semibold text-slate-900">2. Tài khoản</h2>
        <p>Mỗi người dùng chịu trách nhiệm về tính chính xác của thông tin cung cấp. Học sinh dưới 16 tuổi được phụ huynh/người giám hộ tạo và quản lý hồ sơ.</p>
        <h2 className="text-lg font-semibold text-slate-900">3. Học thử và phí kết nối</h2>
        <p>Phụ huynh đặt buổi học thử với gia sư. Khi phụ huynh xác nhận tiếp tục học sau buổi thử, gia sư thanh toán cho Learnly phí kết nối một lần bằng {Math.round(CONNECTION_FEE.rate * 100)}% học phí 4 tuần đầu (tối thiểu {CONNECTION_FEE.min.toLocaleString('vi-VN')}đ, tối đa {CONNECTION_FEE.max.toLocaleString('vi-VN')}đ) trong vòng {CONNECTION_FEE.dueHours} giờ. Nếu lớp kết thúc trong {CONNECTION_FEE.refundWindowDays} ngày đầu vì lý do từ phía phụ huynh, gia sư được xem xét hoàn phí. Học phí hằng tháng do phụ huynh và gia sư thỏa thuận, thanh toán trực tiếp cho gia sư.</p>
        <h2 className="text-lg font-semibold text-slate-900">4. Hủy buổi học</h2>
        <p>Hủy buổi học trong vòng 12 giờ trước giờ học được ghi nhận là hủy muộn và ảnh hưởng tới chỉ số tin cậy của người hủy. Gia sư thường xuyên hủy muộn hoặc vắng mặt có thể bị tạm khóa hồ sơ.</p>
        <h2 className="text-lg font-semibold text-slate-900">5. Hành vi bị cấm</h2>
        <p>Cung cấp thông tin giả, quấy rối, có hành vi không phù hợp với trẻ vị thành niên, viết đánh giá sai sự thật, lách phí kết nối. Learnly có quyền khóa tài khoản vi phạm.</p>
        <h2 className="text-lg font-semibold text-slate-900">6. Khiếu nại</h2>
        <p>Người dùng gửi khiếu nại ngay trong trang lớp học. Learnly phản hồi trong vòng 48 giờ làm việc.</p>
      </article>
    </Container>
  );
}
