import Link from 'next/link';
import { CalendarCheck, MessageCircle, ShieldCheck } from 'lucide-react';
import { TutorCard } from '@/components/domain';
import { ButtonLink, Container, Empty } from '@/components/ui';
import { SITE_URL, provinceShort, provinceSlug, subjectSlug } from '@/lib/seo';
import type { TutorCardData } from '@/lib/types';

export interface LandingProps {
  subject: { id: string; name: string };
  province: { code: number; name: string } | null;
  result: { items: TutorCardData[]; total: number };
  /** Liên kết nội bộ: các tỉnh khác có gia sư môn này */
  otherProvinces: { code: number; name: string; count: number }[];
}

export function SeoLanding({ subject, province, result, otherProvinces }: LandingProps) {
  const where = province ? ` tại ${provinceShort(province.name)}` : '';
  const searchHref = `/gia-su?subjectId=${subject.id}${province ? `&provinceCode=${province.code}` : ''}`;
  const requestHref = `/phu-huynh/dang-yeu-cau?subjectId=${subject.id}`;
  const rates = result.items.map((t) => t.hourlyRate).filter((r) => r > 0).sort((a, b) => a - b);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Gia sư ${subject.name}${where}`,
    itemListElement: result.items.map((t, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE_URL}/gia-su/${t.slug}`, name: t.fullName })),
  };
  return (
    <Container className="py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav className="mb-3 text-sm text-slate-500">
        <Link href="/" className="hover:underline">Trang chủ</Link> › <Link href={`/tim-gia-su/${subjectSlug(subject.id)}`} className="hover:underline">Gia sư {subject.name}</Link>
        {province && <> › {provinceShort(province.name)}</>}
      </nav>
      <h1 className="text-2xl font-bold sm:text-3xl">Gia sư {subject.name}{where}</h1>
      <p className="mt-2 max-w-3xl text-slate-600">
        {result.total > 0
          ? <>Hiện có <b>{result.total}</b> gia sư {subject.name}{where} đã được Learnly xác minh danh tính và bằng cấp{rates.length > 1 ? <>, học phí từ <b>{rates[0].toLocaleString('vi-VN')}đ</b> đến <b>{rates[rates.length - 1].toLocaleString('vi-VN')}đ</b>/giờ</> : null}. Xem hồ sơ, đánh giá thật từ phụ huynh và đặt học thử trước khi quyết định.</>
          : <>Learnly đang mở rộng đội ngũ gia sư {subject.name}{where}. Hãy đăng nhu cầu — đội ngũ Learnly sẽ chủ động tìm và giới thiệu gia sư phù hợp cho bạn.</>}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <ButtonLink href={requestHref}>Đăng nhu cầu miễn phí</ButtonLink>
        {result.total > 0 && <ButtonLink href={searchHref} variant="outline">Lọc theo lớp, giá, lịch học</ButtonLink>}
      </div>

      <div className="mt-8">
        {result.items.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{result.items.map((t) => <TutorCard key={t.id} t={t} />)}</div>
        ) : (
          <Empty title="Chưa có gia sư phù hợp được duyệt">Đăng nhu cầu để được giới thiệu gia sư ngay khi có.</Empty>
        )}
        {result.total > result.items.length && <div className="mt-6 text-center"><ButtonLink href={searchHref} variant="outline">Xem tất cả {result.total} gia sư</ButtonLink></div>}
      </div>

      <section className="mt-12 grid gap-4 sm:grid-cols-3">
        {[
          [ShieldCheck, 'Gia sư đã xác minh', 'Kiểm tra CCCD, bằng cấp, chứng chỉ trước khi hồ sơ được hiển thị.'],
          [CalendarCheck, 'Học thử trước', 'Đặt buổi học thử theo lịch rảnh thật của gia sư, chỉ tiếp tục khi hài lòng.'],
          [MessageCircle, 'Hỗ trợ khi có vấn đề', 'Khiếu nại được xử lý trong 48 giờ; hoàn phí kết nối nếu lớp không tiếp tục.'],
        ].map(([Icon, title, text]) => {
          const I = Icon as typeof ShieldCheck;
          return <div key={title as string} className="card p-5"><I className="h-6 w-6 text-brand-600" /><h2 className="mt-2 font-semibold">{title as string}</h2><p className="mt-1 text-sm text-slate-600">{text as string}</p></div>;
        })}
      </section>

      {otherProvinces.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg font-semibold">Gia sư {subject.name} ở tỉnh/thành khác</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {otherProvinces.map((p) => (
              <Link key={p.code} href={`/tim-gia-su/${subjectSlug(subject.id)}/${provinceSlug(p.name)}`} className="chip hover:border-brand-300">
                {provinceShort(p.name)} ({p.count})
              </Link>
            ))}
          </div>
        </section>
      )}
    </Container>
  );
}
