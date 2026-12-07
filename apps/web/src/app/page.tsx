import { BadgeCheck, CalendarCheck, ClipboardList, HeartHandshake, MessageSquareText, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { HeroSearch } from '@/components/pages/hero-search';
import { ButtonLink, Container } from '@/components/ui';
import { serverApi } from '@/lib/api';

export default async function Home() {
  const tutors = await serverApi<{ total: number }>('/tutors?page=1', 300);
  return (
    <>
      <section className="relative overflow-hidden bg-gradient-to-b from-brand-50 via-white to-slate-50">
        <Container className="py-14 sm:py-20">
          <div className="mx-auto max-w-3xl text-center">
            <span className="chip mb-4 bg-white py-1 text-brand-800 shadow-sm"><ShieldCheck className="h-4 w-4" /> 100% gia sư được xác minh danh tính & bằng cấp</span>
            <h1 className="text-[34px] font-extrabold leading-tight tracking-tight text-slate-900 sm:text-5xl">
              Tìm đúng gia sư cho con,<br className="hidden sm:block" /> <span className="text-brand-700">học thử trước</span> rồi mới quyết định
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
              Cho Learnly biết con đang cần gì — hệ thống đề xuất gia sư khớp lịch học, khu vực và ngân sách, kèm lý do rõ ràng để bạn yên tâm lựa chọn.
            </p>
          </div>
          <div className="mx-auto mt-8 max-w-4xl"><HeroSearch /></div>
          <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <ButtonLink href="/phu-huynh/dang-yeu-cau" variant="secondary" size="lg"><ClipboardList className="h-5 w-5" /> Không biết chọn ai? Đăng yêu cầu miễn phí</ButtonLink>
          </div>
          {tutors && tutors.total > 0 && (
            <p className="mt-4 text-center text-sm text-slate-500">{tutors.total} gia sư đã được duyệt đang nhận học viên</p>
          )}
        </Container>
      </section>

      <Container className="py-14">
        <h2 className="text-center text-2xl font-bold sm:text-3xl">Tìm gia sư trong 3 bước</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            { icon: ClipboardList, title: '1. Mô tả nhu cầu', body: 'Môn, lớp, mục tiêu (lấy lại gốc, ôn thi vào 10…), lịch rảnh, khu vực và ngân sách. Mất khoảng 2 phút.' },
            { icon: Sparkles, title: '2. Nhận đề xuất phù hợp', body: 'Gia sư được xếp hạng theo độ khớp lịch, ngân sách, kinh nghiệm, đánh giá — kèm lý do cụ thể. Gia sư phù hợp cũng có thể chủ động ứng tuyển.' },
            { icon: CalendarCheck, title: '3. Học thử rồi quyết định', body: 'Chọn giờ học thử trong lịch trống của gia sư. Hài lòng thì học tiếp, không thì Learnly gợi ý gia sư khác.' },
          ].map((s) => (
            <div key={s.title} className="card p-6">
              <s.icon className="h-9 w-9 text-brand-700" />
              <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
              <p className="mt-2 text-slate-600">{s.body}</p>
            </div>
          ))}
        </div>
      </Container>

      <section className="bg-white py-14">
        <Container>
          <h2 className="text-center text-2xl font-bold sm:text-3xl">Vì sao phụ huynh yên tâm với Learnly</h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: UserCheck, title: 'Xác minh thật', body: 'Đội ngũ Learnly kiểm tra CCCD và bằng cấp/thẻ sinh viên của từng gia sư trước khi hiển thị.' },
              { icon: BadgeCheck, title: 'Đánh giá thật', body: 'Chỉ phụ huynh đã học với gia sư mới được đánh giá. Không thể mua đánh giá.' },
              { icon: MessageSquareText, title: 'Theo dõi từng buổi', body: 'Sau mỗi buổi, gia sư ghi lại nội dung đã dạy và bài tập về nhà để bạn nắm tiến độ của con.' },
              { icon: HeartHandshake, title: 'Có người hỗ trợ', body: 'Gia sư vắng, dạy không như cam kết? Gửi khiếu nại ngay trong lớp học, Learnly xử lý trong 48 giờ.' },
            ].map((s) => (
              <div key={s.title}>
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50"><s.icon className="h-6 w-6 text-brand-700" /></div>
                <h3 className="mt-3 font-semibold">{s.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{s.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      <Container className="py-14">
        <div className="card flex flex-col items-start gap-6 bg-gradient-to-r from-brand-800 to-brand-700 p-8 text-white sm:flex-row sm:items-center sm:p-10">
          <div className="flex-1">
            <h2 className="text-2xl font-bold">Bạn là gia sư?</h2>
            <p className="mt-2 max-w-xl text-brand-50">Nhận lớp khớp lịch và khu vực của bạn. <b>Không mất phí nếu học thử không thành</b> — chỉ trả phí kết nối khi phụ huynh đồng ý học tiếp.</p>
          </div>
          <ButtonLink href="/tro-thanh-gia-su" variant="secondary" size="lg">Tìm hiểu & đăng ký</ButtonLink>
        </div>
      </Container>
    </>
  );
}
