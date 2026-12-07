import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', '/admin', '/phu-huynh', '/gia-su-panel', '/lop-hoc', '/tin-nhan', '/thong-bao', '/tai-khoan', '/xac-minh', '/quen-mat-khau'],
    }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
