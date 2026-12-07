import { HttpException, Injectable, Logger } from '@nestjs/common';
import { OtpPurpose } from '@prisma/client';
import { createHash, randomInt } from 'crypto';
import { config } from '../../common/config';
import { badRequest } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';

const TTL_MS = 5 * 60_000;
const RESEND_MS = 60_000;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

/** Gửi SMS. Driver "console" chỉ dùng cho dev; production cần cấu hình nhà cung cấp SMS (eSMS). */
interface SmsSender { send(phone: string, text: string): Promise<void> }

class ConsoleSms implements SmsSender {
  private readonly logger = new Logger('SMS');
  async send(phone: string, text: string) { this.logger.warn(`[DEV SMS] ${phone}: ${text}`); }
}

/** eSMS.vn — cần ESMS_API_KEY, ESMS_SECRET_KEY, ESMS_BRANDNAME (brandname đã đăng ký). */
class EsmsSms implements SmsSender {
  async send(phone: string, text: string) {
    const res = await fetch('https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ApiKey: process.env.ESMS_API_KEY,
        SecretKey: process.env.ESMS_SECRET_KEY,
        Brandname: process.env.ESMS_BRANDNAME,
        SmsType: '2',
        Phone: '0' + phone.replace(/^\+84/, ''),
        Content: text,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { CodeResult?: string };
    if (body.CodeResult !== '100') throw new Error(`eSMS lỗi: ${JSON.stringify(body)}`);
  }
}

const hashCode = (phone: string, code: string) => createHash('sha256').update(`${phone}:${code}`).digest('hex');

@Injectable()
export class OtpService {
  private readonly sms: SmsSender = config.otpProvider === 'esms' ? new EsmsSms() : new ConsoleSms();
  /** Chỉ dùng trong test tự động để đọc mã vừa gửi. */
  lastCodeForTest: string | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async send(phone: string, purpose: OtpPurpose) {
    const recent = await this.prisma.otpCode.findMany({
      where: { phone, purpose, createdAt: { gt: new Date(Date.now() - 3600_000) } },
      orderBy: { createdAt: 'desc' },
    });
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < RESEND_MS) {
      throw new HttpException({ message: 'Vui lòng đợi 60 giây trước khi gửi lại mã' }, 429);
    }
    if (recent.length >= MAX_PER_HOUR) {
      throw new HttpException({ message: 'Bạn đã yêu cầu quá nhiều mã, vui lòng thử lại sau 1 giờ' }, 429);
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.otpCode.create({
      data: { phone, purpose, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + TTL_MS) },
    });
    if (!config.isProduction) this.lastCodeForTest = code;
    await this.sms.send(phone, `Ma xac thuc Learnly cua ban la ${code}. Ma co hieu luc 5 phut. Khong chia se ma nay cho bat ky ai.`);
  }

  async verify(phone: string, purpose: OtpPurpose, code: string) {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.attempts >= MAX_ATTEMPTS) throw badRequest('Mã đã hết hạn, vui lòng yêu cầu mã mới');
    if (otp.codeHash !== hashCode(phone, code)) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw badRequest('Mã xác thực không đúng');
    }
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
  }
}
