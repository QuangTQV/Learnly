import type { Metadata } from 'next';
import { SeoLanding } from '@/components/pages/seo-landing';
import { SITE_URL } from '@/lib/seo';
import { loadLanding } from '@/lib/seo-data';

export const revalidate = 600;
type Params = { params: Promise<{ mon: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { mon } = await params;
  const d = await loadLanding(mon);
  const title = `Gia sư ${d.subject.name} uy tín, đã xác minh — học thử trước`;
  return {
    title,
    description: `${d.result.total > 0 ? `${d.result.total} gia sư ${d.subject.name}` : `Gia sư ${d.subject.name}`} online và tại nhà, đã xác minh bằng cấp. Xem đánh giá thật, đặt học thử, không mất phí cho phụ huynh.`,
    alternates: { canonical: `${SITE_URL}/tim-gia-su/${mon}` },
    robots: d.result.total > 0 ? undefined : { index: false, follow: true },
    openGraph: { title, url: `${SITE_URL}/tim-gia-su/${mon}`, type: 'website', locale: 'vi_VN' },
  };
}

export default async function Page({ params }: Params) {
  const { mon } = await params;
  return <SeoLanding {...await loadLanding(mon)} />;
}
