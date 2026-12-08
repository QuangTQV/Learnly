import { Injectable } from '@nestjs/common';
import { detectContactInfo, detectPrepaymentRequest, PREPAYMENT_WARNING } from '@learnly/shared';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';
import { RealtimeService } from '../realtime/realtime.service';

export const CONTACT_WARNING =
  'Lưu ý: trao đổi số điện thoại/Zalo trước buổi học thử sẽ không được Learnly bảo vệ (đổi gia sư, hoàn phí, xử lý khiếu nại). ' +
  'Thông tin liên hệ sẽ tự động hiển thị cho hai bên ngay khi đặt lịch học thử.';

@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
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

  async list(userId: string) {
    const links = await this.prisma.conversationParticipant.findMany({
      where: { userId },
      include: {
        conversation: {
          include: {
            participants: { include: { user: { select: { id: true, fullName: true, avatarFileId: true } } } },
            messages: { orderBy: { createdAt: 'desc' }, take: 1 },
            application: { include: { request: { select: { subjectId: true, gradeLevelId: true } } } },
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
      const req = c.application?.request;
      return {
        id: c.id,
        kind: c.kind,
        lastMessageAt: c.lastMessageAt,
        lastMessage: c.messages[0]?.body ?? null,
        unread,
        other: other ? { id: other.id, fullName: other.fullName, avatarUrl: this.files.publicUrl(other.avatarFileId) } : null,
        context: req ? `${names.subjects.get(req.subjectId)} · ${names.grades.get(req.gradeLevelId)}` : null,
        applicationId: c.applicationId,
        engagementId: c.engagementId,
      };
    }));
  }

  async messages(userId: string, conversationId: string, before?: string) {
    await this.assertParticipant(userId, conversationId);
    const items = await this.prisma.message.findMany({
      where: { conversationId, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return items.reverse();
  }

  private async canSend(conversationId: string) {
    const c = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: { application: true, engagement: true },
    });
    if (c.engagement) return { ok: true, contactRevealed: !!c.engagement.contactRevealedAt };
    if (c.application && ['PENDING', 'ACCEPTED'].includes(c.application.status)) return { ok: true, contactRevealed: false };
    if (c.kind === 'SUPPORT') return { ok: true, contactRevealed: true };
    return { ok: false, contactRevealed: false };
  }

  async send(userId: string, conversationId: string, body: string) {
    await this.assertParticipant(userId, conversationId);
    const state = await this.canSend(conversationId);
    if (!state.ok) throw badRequest('Cuộc trò chuyện đã đóng vì yêu cầu không còn hiệu lực');
    const flagged = !state.contactRevealed && detectContactInfo(body);
    // Đề nghị đặt cọc / trả trước: gắn cờ để người nhận thấy cảnh báo ngay dưới tin nhắn
    const prepay = detectPrepaymentRequest(body);
    const message = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({
        data: { conversationId, senderId: userId, body, flags: [...(flagged ? ['contact_info_detected'] : []), ...(prepay ? ['prepayment_request'] : [])] },
      });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt } });
      await tx.conversationParticipant.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { lastReadAt: m.createdAt },
      });
      return m;
    });
    const participants = await this.prisma.conversationParticipant.findMany({ where: { conversationId } });
    this.realtime.emitToUsers(participants.map((p) => p.userId), 'message', { conversationId, message });
    return { message, warning: prepay ? PREPAYMENT_WARNING : flagged ? CONTACT_WARNING : null };
  }

  async markRead(userId: string, conversationId: string) {
    await this.assertParticipant(userId, conversationId);
    await this.prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId } },
      data: { lastReadAt: new Date() },
    });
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
}
