import { Injectable } from '@nestjs/common';
import { homeworkReviewSchema, homeworkSubmitSchema } from '@learnly/shared';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { EngagementsService } from '../engagements/engagements.service';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Nộp bài tập về nhà (ảnh/PDF) và gia sư chấm, nhận xét. Phụ huynh thấy con có làm bài hay không. */
@Injectable()
export class HomeworkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly engagements: EngagementsService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(userId: string, engagementId: string) {
    await this.engagements.access(userId, engagementId);
    const items = await this.prisma.homeworkSubmission.findMany({
      where: { engagementId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { submittedBy: { select: { fullName: true } } },
    });
    const sessionIds = items.map((i) => i.sessionId).filter((x): x is string => !!x);
    const genIds = items.map((i) => i.generationId).filter((x): x is string => !!x);
    const [sessions, gens] = await Promise.all([
      this.prisma.lessonSession.findMany({ where: { id: { in: sessionIds } }, select: { id: true, startsAt: true, homework: true } }),
      this.prisma.aiGeneration.findMany({ where: { id: { in: genIds } }, select: { id: true, title: true } }),
    ]);
    const files = await this.prisma.fileObject.findMany({ where: { id: { in: items.flatMap((i) => i.fileIds) } }, select: { id: true, mimeType: true } });
    return items.map((i) => ({
      id: i.id, status: i.status, note: i.note, feedback: i.feedback, score: i.score, reviewedAt: i.reviewedAt, createdAt: i.createdAt,
      submittedByName: i.submittedBy.fullName,
      session: sessions.find((s) => s.id === i.sessionId) ?? null,
      worksheet: gens.find((g) => g.id === i.generationId) ?? null,
      files: i.fileIds.map((id) => ({ id, url: this.files.publicUrl(id)!, mimeType: files.find((f) => f.id === id)?.mimeType ?? 'image/jpeg' })),
    }));
  }

  /** Bài tập có thể nộp: buổi học có giao bài về nhà và phiếu bài tập đã gửi cho lớp. */
  async assignable(userId: string, engagementId: string) {
    await this.engagements.access(userId, engagementId);
    const [sessions, sheets] = await Promise.all([
      this.prisma.lessonSession.findMany({
        where: { engagementId, status: 'COMPLETED', homework: { not: null } },
        orderBy: { startsAt: 'desc' }, take: 10, select: { id: true, startsAt: true, homework: true },
      }),
      this.prisma.aiGeneration.findMany({
        where: { engagementId, feature: 'WORKSHEET', sharedAt: { not: null } },
        orderBy: { sharedAt: 'desc' }, take: 10, select: { id: true, title: true },
      }),
    ]);
    return { sessions, worksheets: sheets };
  }

  async submit(userId: string, engagementId: string, input: z.infer<typeof homeworkSubmitSchema>) {
    const { e, role } = await this.engagements.access(userId, engagementId);
    if (role !== 'parent') throw forbidden('Phụ huynh hoặc học viên nộp bài');
    if (['CANCELLED'].includes(e.status)) throw badRequest('Lớp đã hủy');
    await this.files.assertOwnedPrivate(input.fileIds, userId, 'HOMEWORK');
    if (input.sessionId && !(await this.prisma.lessonSession.count({ where: { id: input.sessionId, engagementId } }))) throw badRequest('Buổi học không hợp lệ');
    if (input.generationId && !(await this.prisma.aiGeneration.count({ where: { id: input.generationId, engagementId, sharedAt: { not: null } } }))) throw badRequest('Phiếu bài tập không hợp lệ');
    const sub = await this.prisma.$transaction(async (tx) => {
      const s = await tx.homeworkSubmission.create({
        data: {
          engagementId, submittedById: userId, sessionId: input.sessionId ?? null, generationId: input.generationId ?? null,
          note: input.note ?? null, fileIds: [...new Set(input.fileIds)],
        },
      });
      await this.notifications.notify(tx, e.tutorId, {
        type: 'homework.submitted', title: 'Học sinh vừa nộp bài tập',
        body: input.note ? input.note.slice(0, 140) : `${input.fileIds.length} ảnh bài làm đang chờ bạn chấm.`, link: `/lop-hoc/${e.id}#bai-tap`,
      });
      return s;
    });
    return { id: sub.id };
  }

  async review(userId: string, id: string, input: z.infer<typeof homeworkReviewSchema>) {
    const sub = await this.prisma.homeworkSubmission.findUnique({ where: { id } });
    if (!sub) throw notFound('Bài nộp');
    const { e, role } = await this.engagements.access(userId, sub.engagementId);
    if (role !== 'tutor') throw forbidden('Chỉ gia sư chấm bài');
    await this.prisma.$transaction(async (tx) => {
      await tx.homeworkSubmission.update({
        where: { id }, data: { status: 'REVIEWED', feedback: input.feedback, score: input.score ?? null, reviewedAt: new Date() },
      });
      await this.notifications.notify(tx, await this.engagements.parentIds(e), {
        type: 'homework.reviewed', title: input.score != null ? `Gia sư đã chấm bài: ${input.score}/10` : 'Gia sư đã nhận xét bài tập',
        body: input.feedback.slice(0, 160), link: `/lop-hoc/${e.id}#bai-tap`,
      });
    });
    return { ok: true };
  }
}
