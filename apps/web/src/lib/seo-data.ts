import { notFound } from 'next/navigation';
import { serverApi } from './api';
import { SEO_CACHE_SECONDS, SitemapData, findProvince, findSubject } from './seo';
import type { Catalog, TutorCardData } from './types';

/** Nạp dữ liệu cho trang /tim-gia-su/[mon]/[tinh?] (ISR 10 phút). */
export async function loadLanding(mon: string, tinh?: string) {
  const catalog = await serverApi<Catalog>('/catalog', 3600);
  if (!catalog) throw new Error('Không tải được danh mục');
  const subject = findSubject(catalog, mon);
  const province = tinh ? findProvince(catalog, tinh) : null;
  if (!subject || (tinh && !province)) notFound();
  const qs = new URLSearchParams({ subjectId: subject.id });
  if (province) qs.set('provinceCode', String(province.code));
  const [result, sm] = await Promise.all([
    serverApi<{ items: TutorCardData[]; total: number }>(`/tutors?${qs}`, SEO_CACHE_SECONDS),
    serverApi<SitemapData>('/tutors/sitemap', SEO_CACHE_SECONDS),
  ]);
  const names = new Map(catalog.provinces.map((p) => [p.code, p.name]));
  const otherProvinces = (sm?.coverage ?? [])
    .filter((c) => c.subjectId === subject.id && c.provinceCode !== province?.code && c.count > 0 && names.has(c.provinceCode))
    .sort((a, b) => b.count - a.count)
    .map((c) => ({ code: c.provinceCode, name: names.get(c.provinceCode)!, count: c.count }));
  return { subject, province, result: result ?? { items: [], total: 0 }, otherProvinces };
}
