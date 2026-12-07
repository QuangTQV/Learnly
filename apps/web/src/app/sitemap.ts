import type { MetadataRoute } from 'next';
import { serverApi } from '@/lib/api';
import { SEO_CACHE_SECONDS, SITE_URL, SitemapData, provinceSlug, subjectSlug } from '@/lib/seo';
import type { Catalog } from '@/lib/types';

// Render theo yêu cầu (không prerender lúc build, khi đó API có thể chưa chạy); dữ liệu cache SEO_CACHE_SECONDS
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [data, catalog] = await Promise.all([serverApi<SitemapData>('/tutors/sitemap', SEO_CACHE_SECONDS), serverApi<Catalog>('/catalog', 3600)]);
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE_URL}/gia-su`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/tro-thanh-gia-su`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${SITE_URL}/dieu-khoan`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE_URL}/chinh-sach-bao-mat`, changeFrequency: 'yearly', priority: 0.2 },
  ];
  if (!data || !catalog) return entries;
  // Chỉ đưa vào sitemap những trang có gia sư thật — tránh trang mỏng nội dung
  for (const s of data.subjects) if (s.count > 0) entries.push({ url: `${SITE_URL}/tim-gia-su/${subjectSlug(s.subjectId)}`, changeFrequency: 'daily', priority: 0.8 });
  const provinces = new Map(catalog.provinces.map((p) => [p.code, p.name]));
  for (const c of data.coverage) {
    const name = provinces.get(c.provinceCode);
    if (name && c.count > 0) entries.push({ url: `${SITE_URL}/tim-gia-su/${subjectSlug(c.subjectId)}/${provinceSlug(name)}`, changeFrequency: 'daily', priority: 0.8 });
  }
  for (const t of data.tutors) entries.push({ url: `${SITE_URL}/gia-su/${t.slug}`, lastModified: new Date(t.updatedAt), changeFrequency: 'weekly', priority: 0.6 });
  return entries;
}
