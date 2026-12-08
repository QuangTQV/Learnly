import { Injectable } from '@nestjs/common';
import { Engagement, LessonSession } from '@prisma/client';
import {
  addDaysIso, completeSessionSchema, CONNECTION_FEE, DAY_LABELS, minuteToHHMM, TrialDecisionInput, vnDateIso,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser } from '../../common/auth';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';
import { MessagingService } from '../messaging/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { formatVnDateTime } from '../requests/requests.service';
import { recomputeTutorStats } from '../tutors/tutor-stats';
import { GENERATE_WEEKS_AHEAD, generateOccurrences, LATE_CANCEL_HOURS } from './scheduling';

const LIVE = ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'] as const;

type Role = 'tutor' | 'parent';

@Injectable()
export class EngagementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
    private readonly payments: PaymentsService,
    private readonly messaging: MessagingService,
  ) {}

  /** Xác định vai trò của user trong lớp: gia sư, hoặc phụ huynh/người giám hộ của học sinh. */
  async access(userId: string, engagementId: string): Promise<{ e: Engagement; role: Role }> {
    const e = await this.prisma.engagement.findUnique({ where: { id: engagementId } });
    if (!e) throw notFound('Lớp học');
    if (e.tutorId === userId) return { e, role: 'tutor' };
    if (e.payerUserId === userId) return { e, role: 'parent' };
    const guardian = await this.prisma.studentGuardian.findUnique({
      where: { studentId_guardianUserId: { studentId: e.studentId, guardianUserId: userId } },
    });
    if (guardian) return { e, role: 'parent' };
    throw notFound('Lớp học');
  }

  parentIds(e: Engagement) {
    return this.prisma.studentGuardian
      .findMany({ where: { studentId: e.studentId } })
      .then((g) => [...new Set([e.payerUserId, ...g.map((x) => x.guardianUserId)])]);
  }

  async list(userId: string) {
    const guardianOf = await this.prisma.studentGuardian.findMany({ where: { guardianUserId: userId }, select: { studentId: true } });
    const items = await this.prisma.engagement.findMany({
      where: { OR: [{ tutorId: userId }, { payerUserId: userId }, { studentId: { in: guardianOf.map((g) => g.studentId) } }] },
      orderBy: { updatedAt: 'desc' },
      include: {
        tutor: { include: { user: { select: { fullName: true, avatarFileId: true } } } },
        student: { select: { fullName: true } },
        sessions: { where: { status: 'SCHEDULED', startsAt: { gt: new Date() } }, orderBy: { startsAt: 'asc' }, take: 1 },
      },
    });
    const names = await this.catalog.lookup();
    return items.map((e) => ({
      id: e.id,
      status: e.status,
      role: e.tutorId === userId ? 'tutor' : 'parent',
      subjectName: names.subjects.get(e.subjectId),
      gradeName: names.grades.get(e.gradeLevelId),
      studentName: e.student.fullName,
      tutorName: e.tutor.user.fullName,
      tutorAvatarUrl: this.files.publicUrl(e.tutor.user.avatarFileId),
      origin: e.origin,
      nextSession: e.sessions[0] ?? null,
      hourlyRate: e.hourlyRate,
      updatedAt: e.updatedAt,
    }));
  }

  async detail(userId: string, id: string) {
    const { role } = await this.access(userId, id);
    const e = await this.prisma.engagement.findUniqueOrThrow({
      where: { id },
      include: {
        tutor: { include: { user: { select: { id: true, fullName: true, avatarFileId: true, phone: true } } } },
        payer: { select: { id: true, fullName: true, phone: true } },
        student: true,
        request: { select: { addressDetail: true, wardCode: true, provinceCode: true, description: true } },
        schedules: { where: { effectiveTo: null }, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
        sessions: { orderBy: { startsAt: 'asc' } },
        reviews: true,
        orders: role === 'tutor' ? { orderBy: { createdAt: 'desc' } } : false,
        disputes: { where: { openedById: userId }, orderBy: { createdAt: 'desc' } },
        conversation: { select: { id: true } },
      },
    });
    const names = await this.catalog.lookup();
    const ward = e.request?.wardCode ? await this.prisma.ward.findUnique({ where: { code: e.request.wardCode } }) : null;
    const revealed = !!e.contactRevealedAt && LIVE.includes(e.status as (typeof LIVE)[number]);
    const myReview = e.reviews.find((r) => r.authorId === userId) ?? null;
    const hasCompleted = e.sessions.some((s) => s.status === 'COMPLETED');
    return {
      id: e.id, status: e.status, role, mode: e.mode, hourlyRate: e.hourlyRate, sessionMinutes: e.sessionMinutes,
      subjectName: names.subjects.get(e.subjectId), gradeName: names.grades.get(e.gradeLevelId),
      startedAt: e.startedAt, endedAt: e.endedAt, endReason: e.endReason, trialFeedback: e.trialFeedback,
      conversationId: e.conversation?.id ?? null,
      student: { id: e.student.id, fullName: e.student.fullName, learningNotes: e.student.learningNotes, schoolName: e.student.schoolName },
      tutor: {
        id: e.tutor.userId, slug: e.tutor.slug, fullName: e.tutor.user.fullName,
        avatarUrl: this.files.publicUrl(e.tutor.user.avatarFileId), phone: revealed ? e.tutor.user.phone : null,
      },
      parent: { id: e.payer.id, fullName: e.payer.fullName, phone: revealed ? e.payer.phone : null },
      origin: e.origin,
      location: e.mode === 'ONLINE' ? null : e.request ? {
        provinceName: e.request.provinceCode ? names.provinces.get(e.request.provinceCode) : null,
        wardName: ward?.name ?? null,
        addressDetail: revealed ? e.request.addressDetail : null,
      } : { provinceName: null, wardName: null, addressDetail: revealed ? e.locationNote : null },
      requestDescription: e.request?.description ?? null,
      schedules: e.schedules.map((s) => ({ dayOfWeek: s.dayOfWeek, startMinute: s.startMinute, durationMinutes: s.durationMinutes })),
      sessions: e.sessions,
      orders: role === 'tutor' ? (e as unknown as { orders: unknown[] }).orders : undefined,
      myReview,
      tutorReview: role === 'tutor' ? e.reviews[0] ?? null : undefined,
      canReview: role === 'parent' && hasCompleted && e.origin === 'MARKETPLACE',
      disputes: e.disputes,
    };
  }

  // ---------------- Quyết định sau học thử ----------------

  async trialDecision(user: AuthUser, id: string, input: TrialDecisionInput) {
    const { e, role } = await this.access(user.id, id);
    if (role !== 'parent') throw forbidden('Chỉ phụ huynh quyết định sau buổi học thử');
    const trial = await this.prisma.lessonSession.findFirst({ where: { engagementId: id, isTrial: true, status: { in: ['SCHEDULED', 'COMPLETED'] } }, orderBy: { startsAt: 'desc' } });
    const canDecide = e.status === 'TRIAL_COMPLETED' || (e.status === 'TRIAL_SCHEDULED' && trial && trial.startsAt < new Date());
    if (!canDecide || !trial) throw badRequest('Chỉ quyết định được sau khi buổi học thử đã diễn ra');

    if (!input.continue) {
      await this.prisma.$transaction(async (tx) => {
        await tx.engagement.update({
          where: { id }, data: { status: 'CANCELLED', trialFeedback: input.feedback, endedAt: new Date(), endedById: user.id, endReason: 'Không tiếp tục sau học thử' },
        });
        if (trial.status === 'SCHEDULED') await this.markTrialHappened(tx, trial);
        await recomputeTutorStats(tx, e.tutorId);
        await this.notifications.notify(tx, e.tutorId, {
          type: 'engagement.trial_declined', title: 'Phụ huynh quyết định không tiếp tục sau học thử',
          body: 'Cảm ơn bạn đã dạy thử. Bạn không phải trả phí kết nối cho lớp này.', link: `/lop-hoc/${id}`,
        });
      });
      return { ok: true };
    }

    const today = vnDateIso(new Date());
    if (input.startDate < today) throw badRequest('Ngày bắt đầu không được ở quá khứ');
    if (input.startDate > addDaysIso(today, 30)) throw badRequest('Ngày bắt đầu trong vòng 30 ngày tới');
    const days = new Set(input.schedule.map((s) => s.dayOfWeek));
    if (days.size !== input.schedule.length) throw badRequest('Mỗi ngày trong tuần chỉ một buổi');
    if (input.schedule.some((s) => s.startMinute + e.sessionMinutes > 24 * 60)) throw badRequest('Giờ học vượt quá nửa đêm');

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.engagement.updateMany({
        where: { id, status: { in: ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED'] } },
        data: { status: 'ACTIVE', startedAt: new Date(), trialFeedback: input.feedback ?? null },
      });
      if (!updated.count) throw badRequest('Lớp đã được cập nhật, vui lòng tải lại trang');
      if (trial.status === 'SCHEDULED') await this.markTrialHappened(tx, trial);
      await tx.engagementSchedule.createMany({
        data: input.schedule.map((s) => ({
          engagementId: id, dayOfWeek: s.dayOfWeek, startMinute: s.startMinute, durationMinutes: e.sessionMinutes,
          effectiveFrom: new Date(`${input.startDate}T00:00:00Z`),
        })),
      });
      const fresh = await tx.engagement.findUniqueOrThrow({ where: { id } });
      const { created, skipped } = await this.generateSessions(tx, fresh, input.startDate);
      await this.payments.createConnectionFee(tx, fresh, input.schedule.length);
      await recomputeTutorStats(tx, e.tutorId);
      const scheduleText = input.schedule
        .sort((a, b) => a.dayOfWeek - b.dayOfWeek)
        .map((s) => `${DAY_LABELS[s.dayOfWeek]} ${minuteToHHMM(s.startMinute)}`).join(', ');
      const conv = await tx.conversation.findUnique({ where: { engagementId: id } });
      if (conv) {
        await this.messaging.systemMessage(tx, conv.id,
          `Lớp học chính thức bắt đầu từ ${input.startDate.split('-').reverse().join('/')}. Lịch: ${scheduleText}. ` +
          `Đã tạo ${created} buổi cho ${GENERATE_WEEKS_AHEAD} tuần tới${skipped ? ` (${skipped} buổi trùng lịch khác của gia sư — hai bên hãy thống nhất giờ bù)` : ''}.`);
      }
    });
    return { ok: true };
  }

  private async markTrialHappened(tx: Tx, trial: LessonSession) {
    // Phụ huynh xác nhận buổi thử đã diễn ra dù gia sư chưa kịp ghi nhận
    await tx.lessonSession.update({
      where: { id: trial.id },
      data: { status: 'COMPLETED', completedAt: trial.completedAt ?? new Date(), parentConfirmedAt: new Date() },
    });
  }

  /**
   * Sinh buổi học từ lịch định kỳ tới GENERATE_WEEKS_AHEAD tuần. Bỏ qua buổi đã có
   * hoặc trùng với buổi học khác của gia sư (kiểm tra trước để không làm hỏng transaction).
   */
  async generateSessions(tx: Tx, e: Engagement, fromDate?: string) {
    const today = vnDateIso(new Date());
    const from = fromDate && fromDate > today ? fromDate : today;
    const to = addDaysIso(today, GENERATE_WEEKS_AHEAD * 7);
    const rules = await tx.engagementSchedule.findMany({ where: { engagementId: e.id } });
    const occurrences = generateOccurrences(rules.map((r) => ({
      dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, durationMinutes: r.durationMinutes,
      effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10), effectiveTo: r.effectiveTo?.toISOString().slice(0, 10) ?? null,
    })), from, to).filter((o) => o.startsAt > new Date());
    if (!occurrences.length) return { created: 0, skipped: 0 };
    const existing = await tx.lessonSession.findMany({
      where: {
        tutorId: e.tutorId, status: { in: ['SCHEDULED', 'COMPLETED'] },
        startsAt: { lt: occurrences[occurrences.length - 1].endsAt }, endsAt: { gt: occurrences[0].startsAt },
      },
    });
    const own = await tx.lessonSession.findMany({ where: { engagementId: e.id }, select: { startsAt: true } });
    const ownStarts = new Set(own.map((s) => s.startsAt.getTime()));
    let created = 0;
    let skipped = 0;
    for (const o of occurrences) {
      if (ownStarts.has(o.startsAt.getTime())) continue; // đã sinh (kể cả đã hủy) — không tạo lại
      if (existing.some((s) => s.startsAt < o.endsAt && s.endsAt > o.startsAt)) { skipped++; continue; }
      await tx.lessonSession.create({ data: { engagementId: e.id, tutorId: e.tutorId, startsAt: o.startsAt, endsAt: o.endsAt } });
      created++;
    }
    return { created, skipped };
  }

  // ---------------- Buổi học ----------------

  private async sessionAccess(userId: string, sessionId: string) {
    const s = await this.prisma.lessonSession.findUnique({ where: { id: sessionId } });
    if (!s) throw notFound('Buổi học');
    const { e, role } = await this.access(userId, s.engagementId);
    return { s, e, role };
  }

  async completeSession(userId: string, sessionId: string, input: z.infer<typeof completeSessionSchema>) {
    const { s, e, role } = await this.sessionAccess(userId, sessionId);
    if (role !== 'tutor') throw forbidden('Chỉ gia sư ghi nhận buổi học');
    if (s.status !== 'SCHEDULED') throw badRequest('Buổi học không ở trạng thái chờ');
    if (s.startsAt > new Date()) throw badRequest('Chỉ ghi nhận sau khi buổi học đã bắt đầu');
    await this.prisma.$transaction(async (tx) => {
      await tx.lessonSession.update({
        where: { id: s.id },
        data: {
          status: 'COMPLETED', completedAt: new Date(), tutorSummary: input.tutorSummary,
          topicsCovered: input.topicsCovered, homework: input.homework ?? null, studentEngagement: input.studentEngagement ?? null,
        },
      });
      if (s.isTrial && e.status === 'TRIAL_SCHEDULED') {
        await tx.engagement.update({ where: { id: e.id }, data: { status: 'TRIAL_COMPLETED' } });
      }
      await recomputeTutorStats(tx, e.tutorId);
      await this.notifications.notify(tx, await this.parentIds(e), s.isTrial ? {
        type: 'session.trial_completed', title: 'Buổi học thử đã xong — bạn có muốn tiếp tục?',
        body: 'Xem nhận xét của gia sư và quyết định học tiếp hay tìm gia sư khác.', link: `/lop-hoc/${e.id}`,
      } : {
        type: 'session.completed', title: 'Gia sư đã ghi nhận buổi học',
        body: `Buổi ${formatVnDateTime(s.startsAt)}: ${input.topicsCovered.join(', ')}. Vui lòng xác nhận.`, link: `/lop-hoc/${e.id}`,
      });
    });
    return { ok: true };
  }

  async confirmSession(userId: string, sessionId: string) {
    const { s, role } = await this.sessionAccess(userId, sessionId);
    if (role !== 'parent') throw forbidden();
    if (s.status !== 'COMPLETED' || s.parentConfirmedAt || s.autoConfirmedAt) throw badRequest('Buổi học không chờ xác nhận');
    await this.prisma.lessonSession.update({ where: { id: s.id }, data: { parentConfirmedAt: new Date() } });
    return { ok: true };
  }

  async cancelSession(userId: string, sessionId: string, reason: string) {
    const { s, e, role } = await this.sessionAccess(userId, sessionId);
    if (s.status !== 'SCHEDULED') throw badRequest('Chỉ hủy được buổi học sắp diễn ra');
    if (s.startsAt <= new Date()) throw badRequest('Buổi học đã bắt đầu. Nếu buổi học không diễn ra, hãy báo cáo sự cố.');
    const isLate = s.startsAt.getTime() - Date.now() < LATE_CANCEL_HOURS * 3600_000;
    await this.prisma.$transaction(async (tx) => {
      await tx.lessonSession.update({
        where: { id: s.id },
        data: { status: 'CANCELLED', cancelledById: userId, cancelReason: reason, cancelledAt: new Date(), isLateCancel: isLate },
      });
      if (role === 'tutor') await recomputeTutorStats(tx, e.tutorId);
      const notifyIds = role === 'tutor' ? await this.parentIds(e) : [e.tutorId];
      await this.notifications.notify(tx, notifyIds, {
        type: 'session.cancelled',
        title: `${role === 'tutor' ? 'Gia sư' : 'Phụ huynh'} đã hủy buổi học`,
        body: `Buổi ${formatVnDateTime(s.startsAt)}. Lý do: ${reason}${s.isTrial ? '. Hãy chọn lại giờ học thử.' : ''}`,
        link: `/lop-hoc/${e.id}`,
      });
    });
    return { ok: true, lateCancel: isLate };
  }

  /** Thêm buổi học (học bù, đổi lịch, hoặc đặt lại giờ học thử). */
  async addSession(userId: string, id: string, startsAtIso: string) {
    const { e, role } = await this.access(userId, id);
    if (!['ACTIVE', 'TRIAL_SCHEDULED'].includes(e.status)) throw badRequest('Lớp không ở trạng thái cho phép thêm buổi');
    const startsAt = new Date(startsAtIso);
    if (startsAt.getTime() < Date.now() + 2 * 3600_000) throw badRequest('Buổi học cần được đặt trước ít nhất 2 giờ');
    if (startsAt.getTime() > Date.now() + 60 * 86400_000) throw badRequest('Chỉ đặt buổi học trong vòng 60 ngày tới');
    let isTrial = false;
    if (e.status === 'TRIAL_SCHEDULED') {
      const pendingTrial = await this.prisma.lessonSession.count({ where: { engagementId: id, isTrial: true, status: 'SCHEDULED' } });
      if (pendingTrial) throw badRequest('Lớp đã có buổi học thử sắp diễn ra');
      isTrial = true;
    }
    const endsAt = new Date(startsAt.getTime() + e.sessionMinutes * 60_000);
    const clash = await this.prisma.lessonSession.count({
      where: { tutorId: e.tutorId, status: { in: ['SCHEDULED', 'COMPLETED'] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    });
    if (clash) throw badRequest('Gia sư đã có buổi học khác trùng thời gian này');
    await this.prisma.$transaction(async (tx) => {
      await tx.lessonSession.create({ data: { engagementId: id, tutorId: e.tutorId, isTrial, startsAt, endsAt } });
      await this.notifications.notify(tx, role === 'tutor' ? await this.parentIds(e) : [e.tutorId], {
        type: 'session.added',
        title: isTrial ? 'Đã đặt lại giờ học thử' : 'Có buổi học mới được thêm',
        body: `Lúc ${formatVnDateTime(startsAt)}. Nếu không phù hợp, bạn có thể hủy và trao đổi lại qua tin nhắn.`,
        link: `/lop-hoc/${id}`,
      });
    });
    return { ok: true };
  }

  async end(userId: string, id: string, reason: string) {
    const { e, role } = await this.access(userId, id);
    if (!['ACTIVE', 'PAUSED', 'TRIAL_SCHEDULED'].includes(e.status)) throw badRequest('Lớp không còn hoạt động');
    await this.prisma.$transaction(async (tx) => {
      await tx.engagement.update({
        where: { id },
        data: { status: e.status === 'TRIAL_SCHEDULED' ? 'CANCELLED' : 'ENDED', endedAt: new Date(), endReason: reason, endedById: userId },
      });
      await tx.lessonSession.updateMany({
        where: { engagementId: id, status: 'SCHEDULED', startsAt: { gt: new Date() } },
        data: { status: 'CANCELLED', cancelledById: userId, cancelReason: 'Lớp đã kết thúc', cancelledAt: new Date() },
      });
      await tx.engagementSchedule.updateMany({ where: { engagementId: id, effectiveTo: null }, data: { effectiveTo: new Date() } });
      if (e.status === 'TRIAL_SCHEDULED') await this.payments.cancelOrderForEngagement(tx, id);
      await recomputeTutorStats(tx, e.tutorId);
      await this.notifications.notify(tx, role === 'tutor' ? await this.parentIds(e) : [e.tutorId], {
        type: 'engagement.ended', title: 'Lớp học đã kết thúc', body: `Lý do: ${reason}`, link: `/lop-hoc/${id}`,
      });
    });
    return { ok: true, refundWindowDays: CONNECTION_FEE.refundWindowDays };
  }
}
