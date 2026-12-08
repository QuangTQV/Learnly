import type { Metadata, Viewport } from 'next';
import { BottomNav, Footer, Header } from '@/components/header';
import { Providers } from '@/components/providers';
import { SITE_URL } from '@/lib/seo';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  openGraph: { siteName: 'Learnly', locale: 'vi_VN', type: 'website' },
  title: { default: 'Learnly — Tìm gia sư đã xác minh, học thử trước', template: '%s | Learnly' },
  description: 'Learnly kết nối phụ huynh, học sinh với gia sư đã được xác minh danh tính và bằng cấp. Đề xuất gia sư phù hợp lịch, khu vực, ngân sách. Học thử trước khi quyết định.',
  appleWebApp: { capable: true, title: 'Learnly', statusBarStyle: 'default' },
  icons: { apple: '/icons/180' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0f766e' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body className="flex min-h-screen flex-col">
        <Providers>
          <Header />
          <main className="flex-1">{children}</main>
          <Footer />
          <BottomNav />
        </Providers>
      </body>
    </html>
  );
}
