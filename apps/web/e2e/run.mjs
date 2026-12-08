/**
 * Chạy kiểm thử giao diện (Playwright) trên môi trường cô lập:
 *  1. Tạo database tạm learnly_ui_<ts>, áp migration, seed danh mục + admin.
 *  2. Build API, chạy API ở cổng 4100 (log ra file để đọc OTP dev).
 *  3. Build web vào thư mục .next-e2e (không ghi đè bản build chính), chạy ở cổng 3200.
 *  4. Chạy Playwright; dọn dẹp tiến trình và database tạm dù thành công hay thất bại.
 */
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockAnthropic } from './mock-anthropic.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, '..');
const api = resolve(web, '../api');
const BASE = process.env.TEST_DATABASE_BASE || 'postgresql://learnly:learnly@localhost:5442';
const API_PORT = 4100;
const WEB_PORT = 3200;
const MOCK_AI_PORT = 4199;
const dbName = `learnly_ui_${Date.now()}`;
const dbUrl = `${BASE}/${dbName}`;
const work = mkdtempSync(join(tmpdir(), 'learnly-ui-'));
const apiLog = join(work, 'api.log');
const { PrismaClient } = createRequire(join(api, 'package.json'))('@prisma/client');

const children = [];
const run = (cmd, cwd, env = {}) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

async function adminDb(sql) {
  const db = new PrismaClient({ datasources: { db: { url: `${BASE}/learnly` } } });
  try { await db.$executeRawUnsafe(sql); } finally { await db.$disconnect(); }
}

async function waitFor(url, timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try { if ((await fetch(url)).ok) return; } catch { /* chưa sẵn sàng */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Hết thời gian chờ ${url}`);
}

function start(cmd, args, cwd, env, logFile) {
  const fs = createRequire(import.meta.url)('node:fs');
  const out = logFile ? fs.openSync(logFile, 'a') : 'inherit';
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', out, out] });
  children.push(child);
  return child;
}

let code = 1;
try {
  await adminDb(`CREATE DATABASE "${dbName}"`);
  run('npx prisma migrate deploy', api, { DATABASE_URL: dbUrl });
  run('npx ts-node prisma/seed.ts', api, { DATABASE_URL: dbUrl, ADMIN_PHONE: '0900000001', ADMIN_PASSWORD: 'Admin@12345' });

  const mockAi = await startMockAnthropic(MOCK_AI_PORT);
  children.push({ kill: () => mockAi.close() });
  run('pnpm --filter @learnly/shared build', web);
  run('npx nest build', api);
  const apiEnv = {
    DATABASE_URL: dbUrl, API_PORT: String(API_PORT), APP_URL: `http://localhost:${WEB_PORT}`,
    RATE_LIMIT_PER_MIN: '10000', AUTH_RATE_LIMIT_PER_MIN: '1000', STORAGE_LOCAL_DIR: join(work, 'storage'), SMTP_URL: '', OTP_PROVIDER: 'console', PAYMENT_PROVIDER: 'manual',
    NODE_ENV: 'test',
    // AI chạy thật qua SDK, chỉ trỏ tới server giả lập Anthropic
    AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK_AI_PORT}`,
  };
  start('node', ['dist/main.js'], api, apiEnv, apiLog);
  await waitFor(`http://localhost:${API_PORT}/api/health`);

  const webEnv = { API_INTERNAL_URL: `http://localhost:${API_PORT}`, NEXT_PUBLIC_SOCKET_URL: `http://localhost:${API_PORT}`, NEXT_DIST_DIR: '.next-e2e', SEO_CACHE_SECONDS: '0', SITE_URL: `http://localhost:${WEB_PORT}` };
  if (!process.env.SKIP_WEB_BUILD) run('npx next build', web, webEnv);
  start('npx', ['next', 'start', '-p', String(WEB_PORT)], web, webEnv, join(work, 'web.log'));
  await waitFor(`http://localhost:${WEB_PORT}/`);

  // spawn (không dùng execSync) để event loop vẫn chạy server giả lập Anthropic trong lúc Playwright chạy
  const pw = spawn('npx', ['playwright', 'test', ...process.argv.slice(2)], {
    cwd: web, stdio: 'inherit', env: { ...process.env, E2E_BASE_URL: `http://localhost:${WEB_PORT}`, E2E_API_LOG: apiLog },
  });
  code = await new Promise((r) => pw.on('exit', (c) => r(c ?? 1)));
  if (code !== 0) console.error(`\nLog API/web: ${work}`);
} catch (e) {
  console.error(e);
} finally {
  for (const c of children) c.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  await adminDb(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch((e) => console.error('Không xóa được DB tạm', e));
  process.exit(code);
}
