import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { formatVnd } from '@learnly/shared';
import { PrismaService } from '../../common/prisma.service';
import { AUTO_CONFIRM_HOURS } from '../engagements/scheduling';
import { EngagementsService } from '../engagements/engagements.service';
import { FilesService } from '../files/files.service';
import { MatchingService } from '../matching/matching.service';
import { MessagingService } from '../messaging/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PushService } from '../notifications/push.service';
import { TuitionService } from '../classroom/tuition.service';
import { formatVnDateTime } from '../requests/requests.service';
import { adminIds } from '../trust/trust.module';
import { sendMail } from './mailer';

/**
 * Job nền chạy trong process worker (tách khỏi API).
 * Mỗi job idempotent: chạy lại hoặc chạy trễ đều không gây sai dữ liệu.
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger('Jobs');
  private running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly engagements: EngagementsService,
    private readonly matching: MatchingService,
    private readonly files: FilesService,
    private readonly push: PushService,
    private readonly tuition: TuitionService,
    private readonly messaging: MessagingService,
  ) {}

  private async once(name: string, fn: () => Promise<void>) {
    if (this.running.has(name)) return;
    this.running.add(name);
    try { await fn(); } catch (e) { this.logger.error(`${name}: ${(e as Error).stack}`); } finally { this.running.delete(name); }
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  expireAndEscalate() {
    return this.once('expire', () => this.runExpireAndEscalate());
  }

  async runExpireAndEscalate() {
    const now = new Date();
    // 1. Lời mời gia sư không phản hồi sau 48h
    const expiredInvites = await this.prisma.requestApplication.findMany({
      where: { status: 'PENDING', tutorConfirmedAt: null, expiresAt: { lt: now } },
      include: { request: true, conversation: true },
    });
    for (const a of expiredInvites) {
      await this.prisma.$transaction(async (tx) => {
        const res = await tx.requestApplication.updateMany({ where: { id: a.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
        if (!res.count) return;
        if (a.conversation) await tx.message.create({ data: { conversationId: a.conversation.id, body: 'Lời mời đã hết hạn vì gia sư chưa phản hồi.' } });
        if (a.request.isDirect) await tx.learningRequest.update({ where: { id: a.requestId }, data: { isDirect: false } });
        await this.notifications.notify(tx, a.request.createdById, {
          type: 'application.expired', title: 'Gia sư chưa phản hồi lời mời',
          body: a.request.isDirect ? 'Learnly đã chuyển yêu cầu thành tin tìm gia sư và gợi ý gia sư khác cho bạn.' : 'Bạn có thể mời gia sư khác trong danh sách gợi ý.',
          link: `/phu-huynh/yeu-cau/${a.requestId}`,
        });
      });
      if (a.request.isDirect && a.request.status === 'OPEN') await this.matching.computeForRequest(a.requestId);
    }

    // 2. Nhu cầu hết hạn
    const expiredRequests = await this.prisma.learningRequest.findMany({ where: { status: 'OPEN', expiresAt: { lt: now } } });
    for (const r of expiredRequests) {
      await this.prisma.$transaction(async (tx) => {
        await tx.learningRequest.update({ where: { id: r.id }, data: { status: 'EXPIRED' } });
        await tx.requestApplication.updateMany({ where: { requestId: r.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
        await this.notifications.notify(tx, r.createdById, {
          type: 'request.expired', title: 'Yêu cầu tìm gia sư đã hết hạn',
          body: 'Bạn có thể mở lại yêu cầu chỉ với 1 lần bấm, Learnly sẽ gợi ý lại gia sư mới nhất.', link: `/phu-huynh/yeu-cau/${r.id}`,
        });
      });
    }

    // 3. Nhu cầu chưa đủ gia sư sau 24h → báo admin hỗ trợ ghép tay (mỗi nhu cầu 1 lần)
    const stale = await this.prisma.learningRequest.findMany({
      where: { status: 'OPEN', isDirect: false, adminNotifiedAt: null, createdAt: { lt: new Date(now.getTime() - 24 * 3600_000) } },
      include: { applications: { where: { status: 'PENDING', tutorConfirmedAt: { not: null } } } },
    });
    const needy = stale.filter((r) => r.applications.length < 3);
    if (needy.length) {
      await this.prisma.$transaction(async (tx) => {
        await tx.learningRequest.updateMany({ where: { id: { in: needy.map((r) => r.id) } }, data: { adminNotifiedAt: now } });
        await this.notifications.notify(tx, await adminIds(tx), {
          type: 'admin.requests_need_help', title: `${needy.length} yêu cầu cần hỗ trợ ghép gia sư`,
          body: 'Các yêu cầu này có dưới 3 gia sư sẵn sàng sau 24 giờ.', link: '/admin/yeu-cau',
        });
      });
    }
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  sessionLifecycle() {
    return this.once('sessions', () => this.runSessionLifecycle());
  }

  async runSessionLifecycle() {
    const now = Date.now();
    const sessions = await this.prisma.lessonSession.findMany({
      where: {
        OR: [
          { status: 'SCHEDULED', remindedDayAt: null, startsAt: { gt: new Date(now), lt: new Date(now + 24 * 3600_000) } },
          { status: 'SCHEDULED', remindedHourAt: null, startsAt: { gt: new Date(now), lt: new Date(now + 3600_000) } },
          { status: 'SCHEDULED', overdueNotifiedAt: null, endsAt: { lt: new Date(now - 3 * 3600_000) } },
          { status: 'COMPLETED', parentConfirmedAt: null, autoConfirmedAt: null, completedAt: { lt: new Date(now - AUTO_CONFIRM_HOURS * 3600_000) } },
        ],
      },
      include: { engagement: true },
      take: 500,
    });
    for (const s of sessions) {
      const e = s.engagement;
      if (!['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE'].includes(e.status) && s.status === 'SCHEDULED') continue;
      await this.prisma.$transaction(async (tx) => {
        if (s.status === 'COMPLETED') {
          // Phụ huynh không phản hồi trong 48h → tự xác nhận (vẫn có thể khiếu nại)
          await tx.lessonSession.update({ where: { id: s.id }, data: { autoConfirmedAt: new Date() } });
          return;
        }
        const startsIn = s.startsAt.getTime() - now;
        const both = [e.tutorId, e.payerUserId];
        const when = formatVnDateTime(s.startsAt);
        if (s.endsAt.getTime() < now - 3 * 3600_000) {
          await tx.lessonSession.update({ where: { id: s.id }, data: { overdueNotifiedAt: new Date() } });
          await this.notifications.notify(tx, e.tutorId, {
            type: 'session.overdue', title: 'Bạn chưa ghi nhận buổi học',
            body: `Buổi ${when} chưa được ghi nhận. Hãy cập nhật nội dung đã dạy, hoặc báo nếu buổi học không diễn ra.`, link: `/lop-hoc/${e.id}`,
          });
        } else if (startsIn < 3600_000 && !s.remindedHourAt) {
          await tx.lessonSession.update({ where: { id: s.id }, data: { remindedHourAt: new Date(), remindedDayAt: s.remindedDayAt ?? new Date() } });
          await this.notifications.notify(tx, both, { type: 'session.reminder_hour', title: 'Buổi học bắt đầu sau ít phút', body: `${s.isTrial ? 'Buổi học thử' : 'Buổi học'} lúc ${when}.`, link: `/lop-hoc/${e.id}` });
        } else if (!s.remindedDayAt) {
          await tx.lessonSession.update({ where: { id: s.id }, data: { remindedDayAt: new Date() } });
          await this.notifications.notify(tx, both, { type: 'session.reminder_day', title: 'Nhắc lịch học ngày mai', body: `${s.isTrial ? 'Buổi học thử' : 'Buổi học'} lúc ${when}.`, link: `/lop-hoc/${e.id}` });
        }
      });
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  hourly() {
    return this.once('hourly', async () => {
      await this.runGenerateSessions();
      await this.runOrderReminders();
      await this.runPurgeFiles();
    });
  }

  async runGenerateSessions() {
    const active = await this.prisma.engagement.findMany({ where: { status: 'ACTIVE' } });
    for (const e of active) await this.prisma.$transaction((tx) => this.engagements.generateSessions(tx, e));
  }

  async runOrderReminders() {
    const now = Date.now();
    const orders = await this.prisma.order.findMany({
      where: {
        status: 'PENDING',
        OR: [
          { remindedAt: null, dueAt: { lt: new Date(now + 24 * 3600_000) } },
          { remindedAt: { lt: new Date(now - 24 * 3600_000) }, dueAt: { lt: new Date(now) } },
        ],
      },
    });
    for (const o of orders) {
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({ where: { id: o.id }, data: { remindedAt: new Date() } });
        const overdue = o.dueAt.getTime() < now;
        await this.notifications.notify(tx, o.payerUserId, {
          type: overdue ? 'order.overdue' : 'order.due_soon',
          title: overdue ? 'Phí kết nối đã quá hạn' : 'Phí kết nối sắp đến hạn',
          body: `${formatVnd(o.amount)} — ${overdue ? 'bạn tạm thời không nhận được lớp mới cho tới khi thanh toán.' : 'vui lòng thanh toán trước hạn.'}`,
          link: '/gia-su-panel/thanh-toan',
        });
      });
    }
  }

  async runPurgeFiles() {
    const files = await this.prisma.fileObject.findMany({ where: { purgeAfter: { lt: new Date() }, deletedAt: null }, take: 200 });
    for (const f of files) await this.files.purge(f.id);
    if (files.length) this.logger.log(`Đã xóa ${files.length} file giấy tờ hết hạn lưu trữ`);
  }

  @Cron(CronExpression.EVERY_MINUTE)
  emails() {
    return this.once('emails', () => this.runEmails());
  }

  /** Gửi email cho thông báo mới (với user đã khai báo email). Thông báo vẫn luôn có trong app. */
  async runEmails() {
    const pending = await this.prisma.notification.findMany({
      where: { emailedAt: null, createdAt: { gt: new Date(Date.now() - 6 * 3600_000) }, user: { email: { not: null } } },
      include: { user: { select: { email: true } } },
      orderBy: { createdAt: 'asc' },
      take: 50,
    });
    for (const n of pending) {
      await sendMail(n.user.email!, n.title, n.body, n.link ?? undefined);
      await this.prisma.notification.update({ where: { id: n.id }, data: { emailedAt: new Date() } });
    }
  }

  /** Thông báo đẩy tới điện thoại: gần thời gian thực (15 giây/lần). */
  @Cron('*/15 * * * * *')
  pushes() {
    return this.once('push', async () => {
      await this.push.sendPending();
      // Tin nhắn chưa đọc: đẩy về máy, hoặc thông báo trong app + email nếu chưa bật thông báo đẩy
      await this.messaging.notifyUnread();
    });
  }

  @Cron(CronExpression.EVERY_HOUR)
  tuitionReminders() {
    return this.once('tuition', async () => { await this.tuition.runReminders(); });
  }
}
