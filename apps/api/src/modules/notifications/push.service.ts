import { Injectable, Logger } from '@nestjs/common';
import { pushSubscriptionSchema } from '@learnly/shared';
import * as webpush from 'web-push';
import { z } from 'zod';
import { config } from '../../common/config';
import { PrismaService } from '../../common/prisma.service';

/**
 * Thông báo đẩy (Web Push) tới điện thoại/máy tính đã cài Learnly (PWA) hoặc cho phép thông báo trên trình duyệt.
 * Miễn phí, không cần app native. Bật khi cấu hình khóa VAPID (`npx web-push generate-vapid-keys`).
 */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  /** Cùng tag thì thông báo mới thay thế thông báo cũ trên máy (không chồng chất) */
  tag: string;
}

@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  readonly enabled: boolean;

  constructor(private readonly prisma: PrismaService) {
    this.enabled = !!(config.vapidPublicKey && config.vapidPrivateKey);
    if (this.enabled) webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey!, config.vapidPrivateKey!);
  }

  publicConfig() {
    return { enabled: this.enabled, publicKey: this.enabled ? config.vapidPublicKey! : null };
  }

  async subscribe(userId: string, input: z.infer<typeof pushSubscriptionSchema>, userAgent?: string) {
    // Một endpoint thuộc về một thiết bị; nếu thiết bị đổi tài khoản thì chuyển chủ
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: input.endpoint },
      update: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null },
      create: { userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null },
    });
    return { ok: true };
  }

  async unsubscribe(userId: string, endpoint: string) {
    await this.prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
    return { ok: true };
  }

  async count(userId: string) {
    return this.prisma.pushSubscription.count({ where: { userId } });
  }

  /** Gửi tới mọi thiết bị của một người. Trả về false nếu người đó chưa bật thông báo trên thiết bị nào. */
  async pushToUser(userId: string, payload: PushPayload): Promise<boolean> {
    if (!this.enabled) return false;
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId } });
    if (!subs.length) return false;
    await this.deliver(subs, payload);
    return true;
  }

  private async deliver(subs: { id: string; endpoint: string; p256dh: string; auth: string }[], payload: PushPayload) {
    const body = JSON.stringify(payload);
    await Promise.all(subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 24 * 3600, urgency: 'normal' });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
        else this.logger.warn(`Gửi push thất bại (${status ?? 'mạng'}): ${(e as Error).message}`);
      }
    }));
  }

  /** Gửi thông báo mới tới mọi thiết bị của người nhận (worker gọi định kỳ). Thiết bị đã hủy đăng ký bị xóa. */
  async sendPending() {
    if (!this.enabled) return 0;
    const pending = await this.prisma.notification.findMany({
      where: { pushedAt: null, createdAt: { gt: new Date(Date.now() - 3600_000) }, user: { pushSubscriptions: { some: {} } } },
      include: { user: { select: { pushSubscriptions: true } } },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    for (const n of pending) {
      // Đánh dấu trước: thà lỡ một thông báo đẩy (vẫn có trong app) còn hơn gửi trùng
      const claimed = await this.prisma.notification.updateMany({ where: { id: n.id, pushedAt: null }, data: { pushedAt: new Date() } });
      if (!claimed.count) continue;
      await this.deliver(n.user.pushSubscriptions, { title: n.title, body: n.body, url: n.link ?? '/thong-bao', tag: n.type });
    }
    return pending.length;
  }
}
