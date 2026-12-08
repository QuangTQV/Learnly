import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { detectContactInfo, detectPrepaymentRequest, PREPAYMENT_WARNING } from '@learnly/shared';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';
import { PushService } from '../notifications/push.service';
import { RealtimeService } from '../realtime/realtime.service';

export const CONTACT_WARNING =
  'Lưu ý: trao đổi số điện thoại/Zalo trước buổi học thử sẽ không được Learnly bảo vệ (đổi gia sư, hoàn phí, xử lý khiếu nại). ' +
  'Thông tin liên hệ sẽ tự động hiển thị cho hai bên ngay khi đặt lịch học thử.';

export const SUPPORT_NAME = 'Hỗ trợ Learnly';
const SUPPORT_WELCOME =
  'Chào bạn! Đây là kênh chat với đội ngũ Learnly. Hãy mô tả vấn đề (lớp học, học phí, tài khoản…), có thể gửi kèm ảnh chụp màn hình. ' +
  'Chúng tôi trả lời trong giờ hành chính, thường trong vài giờ.';

/** Tin chưa đọc: chờ một chút trước khi đẩy (người nhận có thể đang mở app và đọc ngay). */
const PUSH_DELAY_MS = 20_000;
/** Mỗi cuộc trò chuyện đẩy tối đa 1 lần/phút — tin mới thay thế thông báo cũ trên máy (cùng tag). */
const PUSH_MIN_INTERVAL_MS = 60_000;
/** Người chưa bật thông báo đẩy: sau thời gian này vẫn chưa đọc thì tạo thông báo trong app (kèm email nếu có). */
const FALLBACK_NOTIFY_MS = 30 * 60_000;

type MessageRow = { id: string; conversationId: string; senderId: string | null; body: string; flags: string[]; fileIds: string[]; createdAt: Date };

@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
    private readonly push: PushService,
  ) {}

  async createForApplication(tx: Tx, applicationId: string, userIds: string[], firstSystemMessage?: string) {
    const conv = await tx.conversation.create({
      data: {
        kind: 'APPLICATION',
        applicationId,
        participants: { create: [...new Set(userIds)].map((userId) => ({ userId })) },
      },
    });
    if (firstSystemMessage) await tx.message.create({ data: { conversationId: conv.id, body: firstSystemMessage } });
    return conv;
  }

  async systemMessage(tx: Tx, conversationId: string, body: string) {
    await tx.message.create({ data: { conversationId, body } });
    await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: new Date() } });
  }

  private async assertParticipant(userId: string, conversationId: string) {
    const p = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
    if (!p) throw notFound('Cuộc trò chuyện');
    return p;
  }

  /** Mô tả ngắn của tin nhắn cho danh sách/thông báo: ảnh không có chữ thì ghi "[Ảnh]". */
  private preview(m: { body: string; fileIds: string[] } | undefined) {
    if (!m) return null;
    if (m.body) return m.body;
    return m.fileIds.length ? `[${m.fileIds.length > 1 ? `${m.fileIds.length} tệp đính kèm` : 'Tệp đính kèm'}]` : '';
  }

  async list(userId: string) {
    const links = await this.prisma.conversationParticipant.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            participants: { include: { user: { select: { id: true, fullName: true, avatarFileId: true } } } },
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
            application: { include: { request: { select: { subjectId: true, gradeLevelId: true } } } },
            engagement: { select: { subjectId: true, gradeLevelId: true } },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: 'desc' } },
      take: 100,
    });
    const names = await this.catalog.lookup();
    return Promise.all(links.map(async (l) => {
      const c = l.conversation;
      const other = c.participants.find((p) => p.userId !== userId)?.user;
      const unread = await this.prisma.message.count({
        where: { conversationId: c.id, createdAt: { gt: l.lastReadAt ?? new Date(0) }, NOT: { senderId: userId } },
      });
      const ctx = c.application?.request ?? c.engagement;
      return {
        id: c.id,
        kind: c.kind,
        lastMessageAt: c.lastMessageAt,
        lastMessage: this.preview(c.messages[0]),
        unread,
        other: c.kind === 'SUPPORT'
          ? { id: 'learnly', fullName: SUPPORT_NAME, avatarUrl: null }
          : other ? { id: other.id, fullName: other.fullName, avatarUrl: this.files.publicUrl(other.avatarFileId) } : null,
        context: ctx ? `${names.subjects.get(ctx.subjectId)} · ${names.grades.get(ctx.gradeLevelId)}` : null,
        applicationId: c.applicationId,
        engagementId: c.engagementId,
      };
    }));
  }

  /** Kèm thông tin tệp (loại) để giao diện hiển thị ảnh hoặc liên kết PDF. */
  private async withAttachments(items: MessageRow[]) {
    const ids = [...new Set(items.flatMap((m) => m.fileIds))];
    const files = ids.length ? await this.prisma.fileObject.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, mimeType: true } }) : [];
    const byId = new Map(files.map((f) => [f.id, f]));
    return items.map((m) => ({
      ...m,
      attachments: m.fileIds.map((id) => byId.get(id)).filter((f): f is { id: string; mimeType: string } => !!f)
        .map((f) => ({ id: f.id, mimeType: f.mimeType, url: `/api/files/${f.id}` })),
    }));
  }

  private async page(conversationId: string, before?: string) {
    const items = await this.prisma.message.findMany({
      where: { conversationId, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return this.withAttachments(items.reverse());
  }

  async messages(userId: string, conversationId: string, before?: string) {
    await this.assertParticipant(userId, conversationId);
    return this.page(conversationId, before);
  }

  /** Người kia đã đọc tới đâu — để hiện "Đã xem" dưới tin của mình. */
  async readState(userId: string, conversationId: string) {
    await this.assertParticipant(userId, conversationId);
    const c = await this.prisma.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { kind: true } });
    const others = await this.prisma.conversationParticipant.findMany({ where: { conversationId, NOT: { userId } }, select: { lastReadAt: true } });
    // Hội thoại hỗ trợ: "đã xem" khi admin đã trả lời sau tin của người dùng
    if (c.kind === 'SUPPORT') {
      const lastStaff = await this.prisma.message.findFirst({
        where: { conversationId, senderId: { not: userId }, NOT: { senderId: null } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true },
      });
      return { othersLastReadAt: lastStaff?.createdAt ?? null };
    }
    const times = others.map((o) => o.lastReadAt).filter((d): d is Date => !!d);
    return { othersLastReadAt: times.length ? new Date(Math.min(...times.map((d) => d.getTime()))) : null };
  }

  private async canSend(conversationId: string) {
    const c = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: { application: true, engagement: true },
    });
    if (c.kind === 'SUPPORT') return { ok: true, contactRevealed: true, kind: c.kind };
    if (c.engagement) return { ok: true, contactRevealed: !!c.engagement.contactRevealedAt, kind: c.kind };
    if (c.application && ['PENDING', 'ACCEPTED'].includes(c.application.status)) return { ok: true, contactRevealed: false, kind: c.kind };
    return { ok: false, contactRevealed: false, kind: c.kind };
  }

  async send(userId: string, conversationId: string, body: string, fileIds: string[] = []) {
    await this.assertParticipant(userId, conversationId);
    const state = await this.canSend(conversationId);
    if (!state.ok) throw badRequest('Cuộc trò chuyện đã đóng vì yêu cầu không còn hiệu lực');
    if (fileIds.length) await this.files.assertOwnedPrivate(fileIds, userId, 'CHAT');
    const flagged = !state.contactRevealed && detectContactInfo(body);
    // Đề nghị đặt cọc / trả trước: gắn cờ để người nhận thấy cảnh báo ngay dưới tin nhắn
    const prepay = state.kind !== 'SUPPORT' && detectPrepaymentRequest(body);
    const message = await this.prisma.$transaction(async (tx) => {
      const previous = state.kind === 'SUPPORT'
        ? await tx.message.findFirst({ where: { conversationId, NOT: { senderId: null } }, orderBy: { createdAt: 'desc' }, select: { senderId: true } })
        : null;
      const m = await tx.message.create({
        data: { conversationId, senderId: userId, body, fileIds, flags: [...(flagged ? ['contact_info_detected'] : []), ...(prepay ? ['prepayment_request'] : [])] },
      });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt } });
      await tx.conversationParticipant.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { lastReadAt: m.createdAt },
      });
      // Hỗ trợ: báo admin khi cuộc trò chuyện chuyển sang "chờ trả lời" (không báo lại từng tin liên tiếp)
      if (state.kind === 'SUPPORT' && previous?.senderId !== userId) await this.notifyAdmins(tx, conversationId, userId, this.preview(m) ?? '');
      return m;
    });
    const participants = await this.prisma.conversationParticipant.findMany({ where: { conversationId } });
    const [withFiles] = await this.withAttachments([message]);
    this.realtime.emitToUsers(participants.map((p) => p.userId), 'message', { conversationId, message: withFiles });
    return { message: withFiles, warning: prepay ? PREPAYMENT_WARNING : flagged ? CONTACT_WARNING : null };
  }

  async markRead(userId: string, conversationId: string) {
    const p = await this.assertParticipant(userId, conversationId);
    const unread = await this.prisma.message.count({
      where: { conversationId, createdAt: { gt: p.lastReadAt ?? new Date(0) }, NOT: { senderId: userId } },
    });
    await this.prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: new Date() },
    });
    // Chỉ báo "đã xem" khi thật sự có tin mới được đọc — tránh hai máy đang mở cùng hội thoại báo qua lại mãi
    if (unread > 0) {
      const others = await this.prisma.conversationParticipant.findMany({ where: { conversationId, NOT: { userId } }, select: { userId: true } });
      this.realtime.emitToUsers(others.map((o) => o.userId), 'message', { conversationId, read: true });
    }
    return { ok: true };
  }

  async unreadTotal(userId: string) {
    const links = await this.prisma.conversationParticipant.findMany({ where: { userId } });
    let total = 0;
    for (const l of links) {
      total += await this.prisma.message.count({
        where: { conversationId: l.conversationId, createdAt: { gt: l.lastReadAt ?? new Date(0) }, NOT: { senderId: userId } },
      });
    }
    return { total };
  }

  // ---------------- Hỗ trợ (chat với Learnly) ----------------

  /** Mở (hoặc lấy lại) cuộc trò chuyện hỗ trợ của người dùng. */
  async openSupport(userId: string) {
    const existing = await this.prisma.conversation.findUnique({ where: { supportUserId: userId }, select: { id: true } });
    if (existing) return { id: existing.id };
    try {
      const c = await this.prisma.conversation.create({
        data: {
          kind: 'SUPPORT', supportUserId: userId,
          participants: { create: { userId } },
          messages: { create: { body: SUPPORT_WELCOME } },
        },
        select: { id: true },
      });
      return { id: c.id };
    } catch (e) {
      // Hai yêu cầu mở cùng lúc: bản kia đã tạo trước
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return { id: (await this.prisma.conversation.findUniqueOrThrow({ where: { supportUserId: userId }, select: { id: true } })).id };
      }
      throw e;
    }
  }

  private async notifyAdmins(tx: Tx, conversationId: string, userId: string, preview: string) {
    const [admins, user] = await Promise.all([
      tx.userRole.findMany({ where: { role: 'ADMIN' }, select: { userId: true } }),
      tx.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true } }),
    ]);
    const ids = admins.map((a) => a.userId).filter((id) => id !== userId);
    if (!ids.length) return;
    await tx.notification.createMany({
      data: ids.map((id) => ({
        userId: id, type: 'support_message', title: `${user.fullName} cần hỗ trợ`,
        body: preview.slice(0, 200), link: `/admin/ho-tro?c=${conversationId}`,
      })),
    });
    setImmediate(() => this.realtime.emitToUsers(ids, 'notification', { type: 'support_message' }));
  }

  /** Admin: danh sách hội thoại hỗ trợ, cuộc đang chờ trả lời lên đầu. */
  async supportInbox() {
    const convs = await this.prisma.conversation.findMany({
      where: { kind: 'SUPPORT' },
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
      include: {
        messages: { where: { NOT: { senderId: null } }, orderBy: { createdAt: 'desc' }, take: 1 },
        participants: { include: { user: { select: { id: true, fullName: true, phone: true, avatarFileId: true, roles: { select: { role: true } } } } } },
      },
    });
    const items = convs.map((c) => {
      const owner = c.participants.find((p) => p.userId === c.supportUserId)?.user;
      const last = c.messages[0];
      return {
        id: c.id,
        lastMessageAt: c.lastMessageAt,
        lastMessage: this.preview(last),
        needsReply: !!last && last.senderId === c.supportUserId,
        user: owner ? { id: owner.id, fullName: owner.fullName, phone: owner.phone, avatarUrl: this.files.publicUrl(owner.avatarFileId), roles: owner.roles.map((r) => r.role) } : null,
      };
    });
    return items.sort((a, b) => Number(b.needsReply) - Number(a.needsReply));
  }

  private async supportConv(conversationId: string) {
    const c = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!c || c.kind !== 'SUPPORT') throw notFound('Cuộc trò chuyện hỗ trợ');
    return c;
  }

  async supportMessages(conversationId: string, before?: string) {
    await this.supportConv(conversationId);
    const items = await this.page(conversationId, before);
    const staffIds = [...new Set(items.map((m) => m.senderId).filter((id): id is string => !!id))];
    const staff = await this.prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, fullName: true } });
    const names = new Map(staff.map((u) => [u.id, u.fullName]));
    return items.map((m) => ({ ...m, senderName: m.senderId ? names.get(m.senderId) ?? null : null }));
  }

  /** Admin trả lời: người dùng thấy tin từ "Hỗ trợ Learnly" và nhận thông báo như tin nhắn thường. */
  async supportReply(adminId: string, conversationId: string, body: string, fileIds: string[] = []) {
    const c = await this.supportConv(conversationId);
    if (fileIds.length) await this.files.assertOwnedPrivate(fileIds, adminId, 'CHAT');
    const m = await this.prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({ data: { conversationId, senderId: adminId, body, fileIds } });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: msg.createdAt } });
      // Đã có người trả lời: đánh dấu đã đọc các thông báo "cần hỗ trợ" của cuộc này cho mọi admin
      await tx.notification.updateMany({ where: { type: 'support_message', link: `/admin/ho-tro?c=${conversationId}`, readAt: null }, data: { readAt: new Date() } });
      return msg;
    });
    const [withFiles] = await this.withAttachments([m]);
    if (c.supportUserId) this.realtime.emitToUsers([c.supportUserId], 'message', { conversationId, message: withFiles });
    return { message: withFiles };
  }

  // ---------------- Báo tin chưa đọc (worker) ----------------

  /**
   * Người nhận chưa đọc tin: đẩy thông báo về máy (gộp theo cuộc trò chuyện), hoặc nếu chưa bật thông báo đẩy
   * thì sau 30 phút tạo thông báo trong app (worker gửi kèm email). Trả về số lần đã báo.
   */
  async notifyUnread(now = new Date()) {
    const rows = await this.prisma.$queryRaw<{
      conversationId: string; userId: string; notifiedAt: Date | null; newest: Date; oldest: Date; count: bigint;
      kind: string; senderId: string; body: string; fileCount: number;
    }[]>`
      SELECT cp."conversationId", cp."userId", cp."notifiedAt", max(m."createdAt") AS newest, min(m."createdAt") AS oldest, count(*) AS count,
             c."kind"::text AS kind,
             (array_agg(m."senderId" ORDER BY m."createdAt" DESC))[1] AS "senderId",
             (array_agg(m."body" ORDER BY m."createdAt" DESC))[1] AS body,
             (array_agg(cardinality(m."fileIds") ORDER BY m."createdAt" DESC))[1] AS "fileCount"
      FROM conversation_participants cp
      JOIN conversations c ON c.id = cp."conversationId"
      JOIN messages m ON m."conversationId" = cp."conversationId"
        AND m."createdAt" > COALESCE(cp."lastReadAt", 'epoch'::timestamp)
        AND m."senderId" IS NOT NULL AND m."senderId" <> cp."userId"
      WHERE m."createdAt" > ${new Date(now.getTime() - 2 * 86400_000)}
      GROUP BY cp."conversationId", cp."userId", cp."notifiedAt", c."kind"
      HAVING max(m."createdAt") > COALESCE(cp."notifiedAt", 'epoch'::timestamp)
      LIMIT 500`;
    let sent = 0;
    for (const r of rows) {
      if (now.getTime() - r.newest.getTime() < PUSH_DELAY_MS) continue;
      if (r.notifiedAt && now.getTime() - r.notifiedAt.getTime() < PUSH_MIN_INTERVAL_MS) continue;
      const hasPush = this.push.enabled && (await this.prisma.pushSubscription.count({ where: { userId: r.userId } })) > 0;
      if (!hasPush && now.getTime() - r.oldest.getTime() < FALLBACK_NOTIFY_MS) continue;
      // Đánh dấu trước để worker chạy song song không báo trùng
      const claimed = await this.prisma.conversationParticipant.updateMany({
        where: { conversationId: r.conversationId, userId: r.userId, notifiedAt: r.notifiedAt },
        data: { notifiedAt: now },
      });
      if (!claimed.count) continue;
      const sender = r.kind === 'SUPPORT'
        ? SUPPORT_NAME
        : (await this.prisma.user.findUnique({ where: { id: r.senderId }, select: { fullName: true } }))?.fullName ?? 'Learnly';
      const count = Number(r.count);
      const text = (r.body || (r.fileCount ? '[Tệp đính kèm]' : '')).slice(0, 160);
      const url = `/tin-nhan?c=${r.conversationId}`;
      if (hasPush) {
        await this.push.pushToUser(r.userId, {
          title: count > 1 ? `${sender} (${count} tin mới)` : sender, body: text, url, tag: `msg-${r.conversationId}`,
        });
      } else {
        await this.prisma.notification.create({
          data: { userId: r.userId, type: 'message_unread', title: `Bạn có ${count} tin nhắn chưa đọc từ ${sender}`, body: text, link: url, pushedAt: now },
        });
        this.realtime.emitToUsers([r.userId], 'notification', { type: 'message_unread' });
      }
      sent++;
    }
    return sent;
  }
}
