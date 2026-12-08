import type { MetadataRoute } from 'next';

/** Cho phép cài Learnly lên màn hình chính điện thoại (PWA) và nhận thông báo đẩy. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Learnly — Gia sư & lớp học',
    short_name: 'Learnly',
    description: 'Tìm gia sư, quản lý lịch học, nhận xét buổi học và học phí.',
    start_url: '/lop-hoc',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0f766e',
    lang: 'vi',
    icons: [
      { src: '/icons/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/512?maskable=1', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
