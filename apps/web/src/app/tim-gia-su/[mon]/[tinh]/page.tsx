import type { Metadata } from 'next';
import { SeoLanding } from '@/components/pages/seo-landing';
import { SITE_URL, provinceShort } from '@/lib/seo';
import { loadLanding } from '@/lib/seo-data';

export const revalidate = 600;
type Params = { params: Promise<{ mon: string; tinh: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { mon, tinh } = await params;
  const d = await loadLanding(mon, tinh);
  const place = provinceShort(d.province!.name);
  const title = `Gia sư ${d.subject.name} tại ${place} — đã xác minh, học thử trước`;
  return {
    title,
    description: `${d.result.total > 0 ? `${d.result.total} gia sư ${d.subject.name} tại ${place}` : `Tìm gia sư ${d.subject.name} tại ${place}`}: dạy tại nhà và online, xác minh CCCD và bằng cấp, đánh giá thật từ phụ huynh.`,
    alternates: { canonical: `${SITE_URL}/tim-gia-su/${mon}/${tinh}` },
    robots: d.result.total > 0 ? undefined : { index: false, follow: true },
    openGraph: { title, url: `${SITE_URL}/tim-gia-su/${mon}/${tinh}`, type: 'website', locale: 'vi_VN' },
  };
}

export default async function Page({ params }: Params) {
  const { mon, tinh } = await params;
  return <SeoLanding {...await loadLanding(mon, tinh)} />;
}
