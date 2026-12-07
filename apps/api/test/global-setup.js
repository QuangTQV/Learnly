const { execSync } = require('child_process');
const { PrismaClient } = require('@prisma/client');

/**
 * Mỗi lần chạy test tạo một database tạm MỚI (không đụng DB dev), áp migration bằng
 * `migrate deploy` (không phá hủy), seed danh mục. Teardown chỉ xóa đúng DB tạm này.
 */
const BASE = process.env.TEST_DATABASE_BASE || 'postgresql://learnly:learnly@localhost:5442';

module.exports = async () => {
  const name = `learnly_e2e_${Date.now()}`;
  const admin = new PrismaClient({ datasources: { db: { url: `${BASE}/learnly` } } });
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  await admin.$disconnect();
  const url = `${BASE}/${name}`;
  process.env.TEST_DATABASE_URL = url;
  process.env.E2E_DB_NAME = name;
  const env = { ...process.env, DATABASE_URL: url, ADMIN_PHONE: '', ADMIN_PASSWORD: '' };
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env });
  execSync('npx ts-node prisma/seed.ts', { stdio: 'inherit', env });
};
