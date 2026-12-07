import { slugify } from '@learnly/shared';
import type { Catalog } from './types';

/** Thời gian cache dữ liệu SEO (giây). Mặc định 10 phút; bộ test đặt 0 để luôn lấy dữ liệu mới. */
export const SEO_CACHE_SECONDS = Number(process.env.SEO_CACHE_SECONDS ?? 600);

export const SITE_URL = (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '');

/** "toan" → "toan", "tieng_anh" → "tieng-anh" */
export const subjectSlug = (id: string) => id.replace(/_/g, '-');
/** "Thành phố Hà Nội" → "ha-noi", "Tỉnh Lào Cai" → "lao-cai" */
export const provinceSlug = (name: string) => slugify(name.replace(/^(Thành phố|Tỉnh)\s+/i, ''));
export const provinceShort = (name: string) => name.replace(/^(Thành phố|Tỉnh)\s+/i, '');

export function findSubject(catalog: Catalog, slug: string) {
  return catalog.subjects.find((s) => subjectSlug(s.id) === slug) ?? null;
}
export function findProvince(catalog: Catalog, slug: string) {
  return catalog.provinces.find((p) => provinceSlug(p.name) === slug) ?? null;
}

export interface SitemapData {
  tutors: { slug: string; updatedAt: string }[];
  coverage: { subjectId: string; provinceCode: number; count: number }[];
  subjects: { subjectId: string; count: number }[];
}
