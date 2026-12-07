import { CalendarClock, CheckCircle2, FileCheck2, Sparkles, Wallet } from 'lucide-react';
import type { Metadata } from 'next';
import { calcConnectionFee, CONNECTION_FEE, formatVnd } from '@learnly/shared';
import { ButtonLink, Container } from '@/components/ui';

export const metadata: Metadata = { title: 'Trở thành gia sư', description: 'Nhận lớp phù hợp lịch và khu vực. Chỉ trả phí kết nối khi học thử thành công.' };

export default function BecomeTutor() {
  const example = calcConnectionFee({ hourlyRate: 200_000, sessionMinutes: 90, sessionsPerWeek: 2 });
  return (
    <Container className="py-12">
      <div className="mx-auto max-w-3xl text-center">
        <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Dạy đúng lớp phù hợp với bạn</h1>
        <p className="mt-3 text-lg text-slate-600">Learnly gợi ý lớp khớp môn, cấp lớp, lịch rảnh và khu vực của bạn. Bạn chủ động ứng tuyển, phụ huynh chủ động mời.</p>
        <div className="mt-6"><ButtonLink href="/dang-ky?role=TUTOR" size="lg">Đăng ký làm gia sư</ButtonLink></div>
      </div>

      <div className="mt-12 grid gap-5 md:grid-cols-2">
        {[
          { icon: FileCheck2, title: 'Hồ sơ được xác minh', body: 'Tải CCCD và bằng cấp/thẻ sinh viên. Learnly duyệt trong vòng 24 giờ. Badge xác minh giúp phụ huynh tin bạn hơn.' },
          { icon: CalendarClock, title: 'Lớp khớp lịch của bạn', body: 'Chỉ hiển thị lớp mà lịch rảnh, khu vực và mức học phí của bạn phù hợp. Phụ huynh đặt học thử trong đúng lịch trống.' },
          { icon: Wallet, title: 'Phí minh bạch, chỉ khi thành công', body: 'Học thử không thành — không mất đồng nào. Lớp chính thức bắt đầu mới tính phí kết nối một lần.' },
          { icon: Sparkles, title: 'Trợ lý AI soạn bài miễn phí', body: 'Soạn giáo án, ra phiếu bài tập kèm đáp án theo chương trình GDPT 2018, viết nhận xét gửi phụ huynh, tổng hợp báo cáo tiến bộ — tiết kiệm hàng giờ mỗi tuần.' },
        ].map((s) => (
          <div key={s.title} className="card p-6">
            <s.icon className="h-8 w-8 text-brand-700" />
            <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
            <p className="mt-2 text-slate-600">{s.body}</p>
          </div>
        ))}
      </div>

      <div className="card mx-auto mt-12 max-w-3xl p-6 sm:p-8">
        <h2 className="text-xl font-bold">Phí kết nối hoạt động thế nào?</h2>
        <ul className="mt-4 space-y-3 text-slate-700">
          {[
            `Phí = ${Math.round(CONNECTION_FEE.rate * 100)}% học phí 4 tuần đầu, tối thiểu ${formatVnd(CONNECTION_FEE.min)}, tối đa ${formatVnd(CONNECTION_FEE.max)}. Trung tâm truyền thống thường thu 30–45%.`,
            'Chỉ phát sinh khi phụ huynh xác nhận học tiếp sau buổi học thử.',
            `Thanh toán trong ${CONNECTION_FEE.dueHours} giờ qua chuyển khoản/QR ngân hàng.`,
            `Lớp kết thúc trong ${CONNECTION_FEE.refundWindowDays} ngày đầu vì lý do từ phía phụ huynh: được xem xét hoàn phí.`,
            'Sau đó, toàn bộ học phí là của bạn — Learnly không thu thêm theo buổi.',
          ].map((t) => <li key={t} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" /> {t}</li>)}
        </ul>
        <p className="mt-5 rounded-xl bg-brand-50 p-4 text-sm text-brand-900">
          Ví dụ: 200.000đ/giờ × 90 phút × 2 buổi/tuần → học phí 4 tuần ≈ {formatVnd(example.monthlyTuition)} → phí kết nối <b>{formatVnd(example.amount)}</b> (một lần).
        </p>
      </div>
    </Container>
  );
}
