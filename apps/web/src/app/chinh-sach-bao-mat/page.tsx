import { Container } from '@/components/ui';

export const metadata = { title: 'Chính sách bảo vệ dữ liệu cá nhân' };

export default function Privacy() {
  return (
    <Container className="max-w-3xl py-10">
      <article className="card space-y-4 p-6 leading-relaxed text-slate-700 sm:p-10">
        <h1 className="text-2xl font-bold text-slate-900">Chính sách bảo vệ dữ liệu cá nhân</h1>
        <p className="text-sm text-slate-500">Xây dựng theo Nghị định 13/2023/NĐ-CP. Bản dự thảo — cần được rà soát pháp lý trước khi vận hành chính thức.</p>
        <h2 className="text-lg font-semibold text-slate-900">Dữ liệu chúng tôi thu thập</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Tài khoản: họ tên, số điện thoại, email (không bắt buộc), ảnh đại diện.</li>
          <li>Hồ sơ học sinh do phụ huynh cung cấp: tên, năm sinh, lớp, trường, ghi chú học tập — chỉ dùng để tìm gia sư phù hợp.</li>
          <li>Gia sư: thông tin hồ sơ, lịch rảnh, khu vực dạy, giấy tờ xác minh (CCCD, bằng cấp).</li>
          <li>Hoạt động: yêu cầu tìm gia sư, tin nhắn, lịch học, nhật ký buổi học, đánh giá, giao dịch.</li>
        </ul>
        <h2 className="text-lg font-semibold text-slate-900">Nguyên tắc</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Thu thập tối thiểu, chỉ dùng cho mục đích kết nối và quản lý học tập.</li>
          <li>Số điện thoại và địa chỉ chi tiết chỉ hiển thị cho đối phương sau khi đặt lịch học thử.</li>
          <li>Gia sư không nhìn thấy tên học sinh và địa chỉ chi tiết khi xem yêu cầu.</li>
          <li>Ảnh CCCD chỉ quản trị viên được xem (mọi lượt xem đều được ghi nhật ký) và tự động xóa 30 ngày sau khi xác minh.</li>
          <li>Learnly không bán dữ liệu cá nhân cho bên thứ ba.</li>
        </ul>
        <h2 className="text-lg font-semibold text-slate-900">Dữ liệu của trẻ em</h2>
        <p>Hồ sơ học sinh dưới 16 tuổi chỉ được tạo bởi phụ huynh/người giám hộ, kèm xác nhận đồng ý xử lý dữ liệu. Phụ huynh có thể chỉnh sửa hoặc xóa hồ sơ bất kỳ lúc nào; khi xóa, thông tin cá nhân được ẩn danh hóa.</p>
        <h2 className="text-lg font-semibold text-slate-900">Quyền của bạn</h2>
        <p>Bạn có quyền truy cập, chỉnh sửa, yêu cầu xóa dữ liệu và rút lại sự đồng ý bằng cách liên hệ bộ phận hỗ trợ của Learnly.</p>
      </article>
    </Container>
  );
}
