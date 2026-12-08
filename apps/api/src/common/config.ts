import { existsSync } from 'fs';

// Nạp .env (nếu có) cho dev; không ghi đè biến môi trường đã đặt sẵn (Docker/production)
if (existsSync('.env')) process.loadEnvFile('.env');

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Thiếu biến môi trường ${name}`);
  return v;
}

export const config = {
  get appUrl() { return required('APP_URL', 'http://localhost:3000'); },
  get port() { return Number(process.env.API_PORT ?? 4000); },
  get cookieSecure() { return process.env.COOKIE_SECURE === 'true'; },
  sessionCookie: 'learnly_session',
  sessionTtlDays: 30,
  get storageDriver() { return (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 's3'; },
  get storageLocalDir() { return process.env.STORAGE_LOCAL_DIR ?? './storage'; },
  get smtpUrl() { return process.env.SMTP_URL; },
  get mailFrom() { return process.env.MAIL_FROM ?? 'Learnly <no-reply@learnly.vn>'; },
  get otpProvider() { return (process.env.OTP_PROVIDER ?? 'console') as 'console' | 'esms'; },
  get paymentProvider() { return (process.env.PAYMENT_PROVIDER ?? 'manual') as 'manual' | 'payos'; },
  /** Web Push (VAPID). Tạo khóa: npx web-push generate-vapid-keys */
  get vapidPublicKey() { return process.env.VAPID_PUBLIC_KEY || undefined; },
  get vapidPrivateKey() { return process.env.VAPID_PRIVATE_KEY || undefined; },
  get vapidSubject() { return process.env.VAPID_SUBJECT || 'mailto:support@learnly.vn'; },
  get isProduction() { return process.env.NODE_ENV === 'production'; },
  /** Nhà cung cấp LLM (xem modules/ai/providers.ts). */
  get aiProvider() { return process.env.AI_PROVIDER || 'anthropic'; },
  /** AI_ENABLED=true/false ghi đè; không đặt thì AI tự bật khi có thông tin xác thực của nhà cung cấp. */
  get aiEnabledOverride(): boolean | undefined { const v = process.env.AI_ENABLED; return v === 'true' ? true : v === 'false' ? false : undefined; },
  /** Không đặt thì dùng model mặc định của nhà cung cấp. */
  get aiModel(): string | undefined { return process.env.AI_MODEL || undefined; },
  /** Trần chi phí AI mỗi tháng (USD); vượt thì tạm dừng tính năng AI để không phát sinh hóa đơn bất ngờ. */
  get aiMonthlyBudgetUsd() { return Number(process.env.AI_MONTHLY_BUDGET_USD ?? 100); },
  /** Số lượt AI mỗi người mỗi ngày. */
  get aiDailyLimitTutor() { return Number(process.env.AI_DAILY_LIMIT_TUTOR ?? 40); },
  get aiDailyLimitOther() { return Number(process.env.AI_DAILY_LIMIT_OTHER ?? 15); },
};

/** Chặn khởi động production với cấu hình chỉ dành cho dev (OTP không tới người dùng, cookie không secure, file nằm trên đĩa máy chủ...). */
export function assertProductionConfig() {
  if (!config.isProduction) return;
  const problems: string[] = [];
  if (config.otpProvider === 'console') problems.push('OTP_PROVIDER=console (OTP chỉ ghi vào log) — cần OTP_PROVIDER=esms');
  if (config.otpProvider === 'esms' && !(process.env.ESMS_API_KEY && process.env.ESMS_SECRET_KEY && process.env.ESMS_BRANDNAME)) problems.push('Thiếu ESMS_API_KEY/ESMS_SECRET_KEY/ESMS_BRANDNAME');
  if (!config.cookieSecure) problems.push('COOKIE_SECURE phải là true (HTTPS)');
  if (!config.appUrl.startsWith('https://')) problems.push('APP_URL phải là https://');
  if (!config.smtpUrl) problems.push('Thiếu SMTP_URL');
  if (config.storageDriver === 's3' && !(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY)) problems.push('Thiếu S3_BUCKET/S3_ACCESS_KEY/S3_SECRET_KEY');
  if (config.paymentProvider === 'payos' && !(process.env.PAYOS_CLIENT_ID && process.env.PAYOS_API_KEY && process.env.PAYOS_CHECKSUM_KEY)) problems.push('Thiếu PAYOS_CLIENT_ID/PAYOS_API_KEY/PAYOS_CHECKSUM_KEY');
  if (config.paymentProvider === 'manual' && (!process.env.BANK_ACCOUNT_NO || /^0+$/.test(process.env.BANK_ACCOUNT_NO))) problems.push('BANK_ACCOUNT_NO chưa được cấu hình (đang là số giả)');
  if (problems.length) throw new Error('Cấu hình production không hợp lệ:\n- ' + problems.join('\n- '));
}
