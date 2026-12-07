import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../../common/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

export interface NotificationInput {
  type: string;
  title: string;
  body: string;
  link?: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeService) {}

  /**
   * Ghi thông báo trong cùng transaction với thay đổi nghiệp vụ (không mất thông báo).
   * Email được worker gửi sau từ chính bảng này.
   */
  async notify(tx: Tx, userIds: string | string[], n: NotificationInput) {
    const ids = [...new Set(Array.isArray(userIds) ? userIds : [userIds])];
    await tx.notification.createMany({ data: ids.map((userId) => ({ userId, ...n })) });
    // Đẩy realtime sau khi commit là lý tưởng; đẩy sớm chỉ khiến client tải lại sớm, không sai dữ liệu.
    setImmediate(() => this.realtime.emitToUsers(ids, 'notification', { type: n.type }));
  }

  async list(userId: string, cursor?: string) {
    const items = await this.prisma.notification.findMany({
      where: { userId, ...(cursor ? { createdAt: { lt: new Date(cursor) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { items, unread };
  }

  markAllRead(userId: string) {
    return this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  }

  markRead(userId: string, id: string) {
    return this.prisma.notification.updateMany({ where: { userId, id }, data: { readAt: new Date() } });
  }
}
