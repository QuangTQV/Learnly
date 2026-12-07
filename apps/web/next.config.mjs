import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const api = process.env.API_INTERNAL_URL || 'http://localhost:4000';

export default {
  // Cho phép bộ test giao diện dùng thư mục build riêng, không ghi đè bản build chính
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@learnly/shared'],
  // Docker: bản chạy độc lập gọn nhẹ (NEXT_STANDALONE=1); truy vết file từ gốc monorepo
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  outputFileTracingRoot: join(dirname(fileURLToPath(import.meta.url)), '../..'),
  // Web và API cùng origin (/api) → cookie phiên an toàn, không cần CORS ở trình duyệt
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
  poweredByHeader: false,
};
