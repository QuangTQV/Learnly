import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { disputeSchema, reportSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../../common/auth';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { ZodPipe } from '../../common/zod';
import { NotificationsService } from '../notifications/notifications.service';

export async function adminIds(prisma: Pick<PrismaService, 'userRole'>) {
  return (await prisma.userRole.findMany({ where: { role: 'ADMIN' }, select: { userId: true } })).map((r) => r.userId);
}

@Injectable()
export class TrustService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  async openDispute(userId: string, input: z.infer<typeof disputeSchema>) {
    const e = await this.prisma.engagement.findUnique({ where: { id: input.engagementId }, include: { student: { include: { guardians: true } } } });
    const isParty = e && (e.tutorId === userId || e.payerUserId === userId || e.student.guardians.some((g) => g.guardianUserId === userId));
    if (!e || !isParty) throw notFound('Lớp học');
    let session = null;
    if (input.sessionId) {
      session = await this.prisma.lessonSession.findFirst({ where: { id: input.sessionId, engagementId: e.id } });
      if (!session) throw notFound('Buổi học');
    }
    const open = await this.prisma.dispute.count({ where: { engagementId: e.id, openedById: userId, status: 'OPEN' } });
    if (open >= 3) throw badRequest('Bạn đang có khiếu nại chờ xử lý cho lớp này. Learnly sẽ phản hồi sớm.');
    await this.prisma.$transaction(async (tx) => {
      await tx.dispute.create({
        data: { engagementId: e.id, sessionId: session?.id ?? null, openedById: userId, type: input.type, description: input.description },
      });
      // Buổi học bị báo "không diễn ra" chuyển sang trạng thái khiếu nại cho tới khi admin kết luận
      if (session && input.type === 'NO_SHOW' && ['SCHEDULED', 'COMPLETED'].includes(session.status) && session.startsAt < new Date()) {
        await tx.lessonSession.update({ where: { id: session.id }, data: { status: 'DISPUTED' } });
      }
      await this.notifications.notify(tx, await adminIds(tx), {
        type: 'admin.dispute_opened', title: 'Khiếu nại mới', body: input.description.slice(0, 140), link: '/admin/khieu-nai',
      });
    });
    return { ok: true };
  }

  myDisputes(userId: string) {
    return this.prisma.dispute.findMany({ where: { openedById: userId }, orderBy: { createdAt: 'desc' } });
  }

  async report(userId: string, input: z.infer<typeof reportSchema>) {
    await this.prisma.$transaction(async (tx) => {
      await tx.report.create({ data: { reporterId: userId, ...input } });
      await this.notifications.notify(tx, await adminIds(tx), {
        type: 'admin.report_opened', title: 'Báo cáo vi phạm mới', body: input.reason, link: '/admin/khieu-nai',
      });
    });
    return { ok: true };
  }
}

@Controller()
export class TrustController {
  constructor(private readonly trust: TrustService) {}

  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('disputes')
  dispute(@CurrentUser() user: AuthUser, @Body(new ZodPipe(disputeSchema)) body: z.infer<typeof disputeSchema>) {
    return this.trust.openDispute(user.id, body);
  }

  @Get('disputes/mine')
  mine(@CurrentUser() user: AuthUser) { return this.trust.myDisputes(user.id); }

  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post('reports')
  report(@CurrentUser() user: AuthUser, @Body(new ZodPipe(reportSchema)) body: z.infer<typeof reportSchema>) {
    return this.trust.report(user.id, body);
  }
}

@Module({ controllers: [TrustController], providers: [TrustService] })
export class TrustModule {}
