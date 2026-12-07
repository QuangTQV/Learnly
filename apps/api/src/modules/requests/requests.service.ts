import { Injectable } from '@nestjs/common';
import { LearningRequest } from '@prisma/client';
import {
  DAY_LABELS, formatVnd, learningRequestSchema, minuteToHHMM, toVnParts, WeeklySlot,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, requirePhoneVerified } from '../../common/auth';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { MatchingService } from '../matching/matching.service';
import { scoreTutor } from '../matching/scoring';
import { MessagingService } from '../messaging/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { StudentsService } from '../students/students.module';
import { MIN_BOOKING_LEAD_HOURS, TutorPublicService } from '../tutors/tutor-public.service';

export const REQUEST_TTL_DAYS = 14;
export const INVITE_TTL_HOURS = 48;
const MAX_OPEN_REQUESTS = 5;
const MAX_PENDING_APPLICATIONS = 20;

export function formatVnDateTime(d: Date) {
  const p = toVnParts(d);
  return `${minuteToHHMM(p.minuteOfDay)} ${DAY_LABELS[p.dayOfWeek]}, ${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year}`;
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly students: StudentsService,
    private readonly matching: MatchingService,
    private readonly messaging: MessagingService,
    private readonly notifications: NotificationsService,
    private readonly tutors: TutorPublicService,
    private readonly payments: PaymentsService,
  ) {}

  // ================= Phụ huynh =================

  async create(user: AuthUser, input: z.infer<typeof learningRequestSchema>) {
    requirePhoneVerified(user);
    await this.students.assertGuardian(user.id, input.studentId);
    await this.catalog.assertValid({
      subjectId: input.subjectId, gradeLevelIds: [input.gradeLevelId], goalTagIds: input.goalTagIds,
      provinceCode: input.provinceCode, wardCode: input.wardCode,
    });
    const openCount = await this.prisma.learningRequest.count({ where: { createdById: user.id, status: 'OPEN' } });
    if (openCount >= MAX_OPEN_REQUESTS) throw badRequest(`Bạn đang có ${openCount} yêu cầu mở. Hãy đóng bớt trước khi đăng thêm.`);

    let directTutor: { userId: string; hourlyRate: number } | null = null;
    if (input.directTutorId) {
      const t = await this.prisma.tutorProfile.findUnique({
        where: { userId: input.directTutorId },
        include: { subjects: { where: { subjectId: input.subjectId, gradeLevelId: input.gradeLevelId } }, user: true },
      });
      if (!t || t.status !== 'APPROVED' || !t.isAcceptingStudents || t.user.status !== 'ACTIVE') throw badRequest('Gia sư hiện không nhận học viên mới');
      if (!t.subjects.length) throw badRequest('Gia sư không dạy môn/cấp lớp này');
      if (t.userId === user.id) throw badRequest('Không thể tự đặt lịch với chính mình');
      directTutor = t;
    }

    const { directTutorId, directMessage, ...data } = input;
    const request = await this.prisma.$transaction(async (tx) => {
      const request = await tx.learningRequest.create({
        data: {
          ...data,
          provinceCode: input.provinceCode ?? null,
          wardCode: input.mode === 'ONLINE' ? null : input.wardCode ?? null,
          addressDetail: input.addressDetail ?? null,
          tutorGenderPref: input.tutorGenderPref ?? null,
          preferredSlots: input.preferredSlots,
          createdById: user.id,
          isDirect: !!directTutor,
          expiresAt: new Date(Date.now() + REQUEST_TTL_DAYS * 86400_000),
        },
      });
      if (directTutor) {
        await this.createInvitation(tx, request, directTutor.userId, 'DIRECT_BOOKING', user.id, directMessage ?? undefined);
      }
      return request;
    });

    if (!directTutor) {
      const ranked = await this.matching.computeForRequest(request.id);
      // Báo cho các gia sư phù hợp nhất để nhu cầu được phản hồi nhanh
      if (ranked.length) {
        const names = await this.catalog.lookup();
        await this.prisma.$transaction((tx) => this.notifications.notify(tx, ranked.map((r) => r.tutorId), {
          type: 'request.matched_you',
          title: 'Có lớp mới phù hợp với bạn',
          body: `${names.subjects.get(request.subjectId)} ${names.grades.get(request.gradeLevelId)} — xem chi tiết và ứng tuyển.`,
          link: `/gia-su-panel/lop-moi`,
        }));
      }
    }
    return { id: request.id };
  }

  private async createInvitation(
    tx: Tx, request: LearningRequest, tutorId: string,
    origin: 'PARENT_INVITED' | 'DIRECT_BOOKING' | 'ADMIN_PROPOSED', actorId: string, message?: string,
  ) {
    const app = await tx.requestApplication.create({
      data: {
        requestId: request.id, tutorId, origin, inviteMessage: message ?? null,
        expiresAt: new Date(Date.now() + INVITE_TTL_HOURS * 3600_000),
      },
    });
    await tx.tutorProfile.update({ where: { userId: tutorId }, data: { applicationsTotal: { increment: 1 } } });
    const names = await this.catalog.lookup();
    const subject = `${names.subjects.get(request.subjectId)} ${names.grades.get(request.gradeLevelId)}`;
    await this.messaging.createForApplication(tx, app.id, [request.createdById, tutorId],
      origin === 'ADMIN_PROPOSED'
        ? `Learnly đề xuất gia sư cho yêu cầu ${subject}.${message ? ` Ghi chú: ${message}` : ''}`
        : `Phụ huynh mời gia sư nhận lớp ${subject}.${message ? `\n\n"${message}"` : ''}`);
    await tx.matchSuggestion.updateMany({ where: { requestId: request.id, tutorId }, data: { invitedAt: new Date() } });
    await this.notifications.notify(tx, tutorId, {
      type: 'application.invited',
      title: origin === 'ADMIN_PROPOSED' ? 'Learnly đề xuất bạn cho một lớp' : 'Bạn nhận được lời mời dạy',
      body: `${subject}. Vui lòng phản hồi trong ${INVITE_TTL_HOURS} giờ.`,
      link: `/gia-su-panel/ung-tuyen`,
    });
    if (actorId !== request.createdById) {
      await this.notifications.notify(tx, request.createdById, {
        type: 'application.admin_proposed',
        title: 'Learnly đã đề xuất thêm gia sư',
        body: `Cho yêu cầu ${subject}. Gia sư sẽ xác nhận trước khi bạn chọn lịch học thử.`,
        link: `/phu-huynh/yeu-cau/${request.id}`,
      });
    }
    return app;
  }

  private async getOwnRequest(userId: string, id: string) {
    const r = await this.prisma.learningRequest.findUnique({ where: { id } });
    if (!r || r.createdById !== userId) throw notFound('Yêu cầu');
    return r;
  }

  async listMine(userId: string) {
    const items = await this.prisma.learningRequest.findMany({
      where: { createdById: userId },
      orderBy: { createdAt: 'desc' },
      include: {
        student: { select: { fullName: true } },
        applications: { select: { status: true, tutorConfirmedAt: true } },
      },
    });
    const names = await this.catalog.lookup();
    return items.map((r) => ({
      id: r.id, status: r.status, createdAt: r.createdAt, expiresAt: r.expiresAt, isDirect: r.isDirect,
      studentName: r.student.fullName,
      subjectName: names.subjects.get(r.subjectId), gradeName: names.grades.get(r.gradeLevelId),
      readyApplications: r.applications.filter((a) => a.status === 'PENDING' && a.tutorConfirmedAt).length,
      waitingApplications: r.applications.filter((a) => a.status === 'PENDING' && !a.tutorConfirmedAt).length,
    }));
  }

  async detail(userId: string, id: string) {
    const r = await this.prisma.learningRequest.findUnique({
      where: { id },
      include: {
        student: true,
        suggestions: { orderBy: { rank: 'asc' } },
        applications: { include: { conversation: { select: { id: true } }, engagement: { select: { id: true, status: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!r || r.createdById !== userId) throw notFound('Yêu cầu');
    const names = await this.catalog.lookup();
    const tutorIds = [...new Set([...r.suggestions.map((s) => s.tutorId), ...r.applications.map((a) => a.tutorId)])];
    const cards = new Map((await this.tutors.cards(tutorIds)).map((c) => [c.id, c]));
    const appliedIds = new Set(r.applications.map((a) => a.tutorId));
    const ward = r.wardCode ? await this.prisma.ward.findUnique({ where: { code: r.wardCode } }) : null;
    return {
      ...this.present(r, names, ward?.name ?? null),
      studentName: r.student.fullName,
      addressDetail: r.addressDetail,
      suggestions: r.suggestions
        .filter((s) => !appliedIds.has(s.tutorId) && cards.has(s.tutorId))
        .map((s) => ({ tutor: cards.get(s.tutorId)!, score: s.score, reasons: s.reasons as string[], breakdown: s.breakdown })),
      applications: r.applications.filter((a) => cards.has(a.tutorId)).map((a) => ({
        id: a.id, origin: a.origin, status: a.status, message: a.message, inviteMessage: a.inviteMessage,
        proposedRate: a.proposedRate, tutorConfirmed: !!a.tutorConfirmedAt, expiresAt: a.expiresAt, createdAt: a.createdAt,
        conversationId: a.conversation?.id ?? null, engagement: a.engagement, tutor: cards.get(a.tutorId)!,
      })),
    };
  }

  /** Bản trình bày nhu cầu (không có tên học sinh/địa chỉ chi tiết — an toàn để gia sư xem). */
  present(r: LearningRequest, names: Awaited<ReturnType<CatalogService['lookup']>>, wardName: string | null) {
    return {
      id: r.id, status: r.status, createdAt: r.createdAt, expiresAt: r.expiresAt, isDirect: r.isDirect,
      subjectId: r.subjectId, subjectName: names.subjects.get(r.subjectId),
      gradeLevelId: r.gradeLevelId, gradeName: names.grades.get(r.gradeLevelId),
      goals: r.goalTagIds.map((g) => names.goals.get(g)).filter(Boolean) as string[],
      description: r.description, mode: r.mode,
      provinceName: r.provinceCode ? names.provinces.get(r.provinceCode) ?? null : null, wardName,
      budgetMin: r.budgetMin, budgetMax: r.budgetMax, sessionsPerWeek: r.sessionsPerWeek, sessionMinutes: r.sessionMinutes,
      preferredSlots: r.preferredSlots as unknown as WeeklySlot[], tutorGenderPref: r.tutorGenderPref,
    };
  }

  async invite(user: AuthUser, id: string, tutorId: string, message?: string) {
    const r = await this.getOwnRequest(user.id, id);
    if (r.status !== 'OPEN') throw badRequest('Yêu cầu không còn mở');
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId: tutorId }, include: { user: true } });
    if (!t || t.status !== 'APPROVED' || t.user.status !== 'ACTIVE' || !t.isAcceptingStudents) throw badRequest('Gia sư hiện không nhận học viên mới');
    const exists = await this.prisma.requestApplication.findUnique({ where: { requestId_tutorId: { requestId: id, tutorId } } });
    if (exists) throw conflict('Bạn đã mời hoặc gia sư đã ứng tuyển yêu cầu này');
    const pending = await this.prisma.requestApplication.count({ where: { requestId: id, status: 'PENDING' } });
    if (pending >= 10) throw badRequest('Bạn đang chờ phản hồi từ 10 gia sư. Hãy chọn hoặc từ chối bớt trước khi mời thêm.');
    await this.prisma.$transaction((tx) => this.createInvitation(tx, r, tutorId, 'PARENT_INVITED', user.id, message));
    return this.detail(user.id, id);
  }

  async cancel(userId: string, id: string) {
    const r = await this.getOwnRequest(userId, id);
    if (r.status !== 'OPEN') throw badRequest('Chỉ hủy được yêu cầu đang mở');
    await this.prisma.$transaction(async (tx) => {
      await tx.learningRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.closePendingApplications(tx, id, 'Phụ huynh đã đóng yêu cầu này.');
    });
    return { ok: true };
  }

  async reopen(userId: string, id: string) {
    const r = await this.getOwnRequest(userId, id);
    if (!['CANCELLED', 'EXPIRED', 'MATCHED'].includes(r.status)) throw badRequest('Yêu cầu đang mở');
    if (r.status === 'MATCHED') {
      const live = await this.prisma.engagement.count({
        where: { requestId: id, status: { in: ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'] } },
      });
      if (live) throw badRequest('Yêu cầu đang có lớp học hoạt động');
    }
    await this.prisma.learningRequest.update({
      where: { id },
      data: { status: 'OPEN', isDirect: false, adminNotifiedAt: null, expiresAt: new Date(Date.now() + REQUEST_TTL_DAYS * 86400_000) },
    });
    await this.matching.computeForRequest(id);
    return this.detail(userId, id);
  }

  async refreshSuggestions(userId: string, id: string) {
    const r = await this.getOwnRequest(userId, id);
    if (r.status !== 'OPEN') throw badRequest('Yêu cầu không còn mở');
    await this.matching.computeForRequest(id);
    return this.detail(userId, id);
  }

  async closePendingApplications(tx: Tx, requestId: string, reason: string, exceptId?: string) {
    const pending = await tx.requestApplication.findMany({
      where: { requestId, status: 'PENDING', ...(exceptId ? { id: { not: exceptId } } : {}) },
      include: { conversation: true },
    });
    for (const a of pending) {
      await tx.requestApplication.update({ where: { id: a.id }, data: { status: 'DECLINED', respondedAt: new Date() } });
      if (a.conversation) await this.messaging.systemMessage(tx, a.conversation.id, reason);
    }
    if (pending.length) {
      await this.notifications.notify(tx, pending.map((a) => a.tutorId), {
        type: 'application.closed', title: 'Một yêu cầu bạn quan tâm đã đóng', body: reason, link: '/gia-su-panel/ung-tuyen',
      });
    }
  }

  /** Phụ huynh chọn gia sư + giờ học thử → tạo lớp ở trạng thái học thử, lộ liên hệ 2 bên. */
  async accept(user: AuthUser, applicationId: string, trialStartsAtIso: string) {
    const app = await this.prisma.requestApplication.findUnique({
      where: { id: applicationId },
      include: { request: true, tutor: { include: { availability: true, user: true } }, conversation: true },
    });
    if (!app || app.request.createdById !== user.id) throw notFound('Ứng tuyển');
    if (app.status !== 'PENDING') throw badRequest('Ứng tuyển không còn hiệu lực');
    if (!app.tutorConfirmedAt) throw badRequest('Gia sư chưa xác nhận nhận lớp');
    if (app.request.status !== 'OPEN') throw badRequest('Yêu cầu không còn mở');
    if (app.tutor.status !== 'APPROVED' || app.tutor.user.status !== 'ACTIVE') throw badRequest('Gia sư hiện không nhận lớp');

    const start = new Date(trialStartsAtIso);
    const end = new Date(start.getTime() + app.request.sessionMinutes * 60_000);
    if (start.getTime() < Date.now() + MIN_BOOKING_LEAD_HOURS * 3600_000) {
      throw badRequest(`Buổi học thử cần được đặt trước ít nhất ${MIN_BOOKING_LEAD_HOURS} giờ`);
    }
    if (start.getTime() > Date.now() + 30 * 86400_000) throw badRequest('Chỉ đặt học thử trong vòng 30 ngày tới');
    const p = toVnParts(start);
    const inAvailability = app.tutor.availability.some((a) =>
      a.dayOfWeek === p.dayOfWeek && a.startMinute <= p.minuteOfDay && p.minuteOfDay + app.request.sessionMinutes <= a.endMinute);
    if (!inAvailability) throw badRequest('Thời gian này nằm ngoài lịch rảnh của gia sư. Hãy chọn trong các khung giờ gợi ý.');

    const engagement = await this.prisma.$transaction(async (tx) => {
      // Khóa lạc quan: chỉ một phụ huynh/lần chấp nhận thành công
      const updated = await tx.requestApplication.updateMany({
        where: { id: app.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', respondedAt: new Date() },
      });
      if (!updated.count) throw conflict('Ứng tuyển vừa được cập nhật, vui lòng tải lại trang');
      await tx.learningRequest.update({ where: { id: app.requestId }, data: { status: 'MATCHED' } });
      const engagement = await tx.engagement.create({
        data: {
          requestId: app.requestId, applicationId: app.id, tutorId: app.tutorId, studentId: app.request.studentId,
          payerUserId: user.id, subjectId: app.request.subjectId, gradeLevelId: app.request.gradeLevelId,
          mode: app.request.mode, hourlyRate: app.proposedRate ?? app.tutor.hourlyRate,
          sessionMinutes: app.request.sessionMinutes, contactRevealedAt: new Date(),
        },
      });
      await tx.lessonSession.create({
        data: { engagementId: engagement.id, tutorId: app.tutorId, isTrial: true, startsAt: start, endsAt: end },
      });
      if (app.conversation) {
        await tx.conversation.update({ where: { id: app.conversation.id }, data: { kind: 'ENGAGEMENT', engagementId: engagement.id } });
        await this.messaging.systemMessage(tx, app.conversation.id,
          `Đã hẹn buổi học thử lúc ${formatVnDateTime(start)}. Số điện thoại của hai bên đã hiển thị trong trang lớp học.`);
      }
      await this.closePendingApplications(tx, app.requestId, 'Phụ huynh đã chọn gia sư khác cho yêu cầu này. Cảm ơn bạn đã quan tâm!', app.id);
      await this.notifications.notify(tx, app.tutorId, {
        type: 'engagement.trial_booked',
        title: 'Bạn đã được chọn! Lịch học thử đã được đặt',
        body: `Buổi học thử lúc ${formatVnDateTime(start)}.`,
        link: `/lop-hoc/${engagement.id}`,
      });
      return engagement;
    });
    return { engagementId: engagement.id };
  }

  async parentDecline(userId: string, applicationId: string) {
    const app = await this.prisma.requestApplication.findUnique({ where: { id: applicationId }, include: { request: true, conversation: true } });
    if (!app || app.request.createdById !== userId) throw notFound('Ứng tuyển');
    if (app.status !== 'PENDING') throw badRequest('Ứng tuyển không còn hiệu lực');
    await this.prisma.$transaction(async (tx) => {
      await tx.requestApplication.update({ where: { id: app.id }, data: { status: 'DECLINED', respondedAt: new Date() } });
      if (app.conversation) await this.messaging.systemMessage(tx, app.conversation.id, 'Phụ huynh đã không chọn ứng tuyển này.');
      await this.notifications.notify(tx, app.tutorId, {
        type: 'application.declined', title: 'Phụ huynh đã chọn phương án khác',
        body: 'Đừng nản lòng — hãy tiếp tục ứng tuyển các lớp phù hợp.', link: '/gia-su-panel/lop-moi',
      });
    });
    return { ok: true };
  }

  // ================= Gia sư =================

  private async assertApprovedTutor(userId: string) {
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId } });
    if (!t || t.status !== 'APPROVED') throw forbidden('Hồ sơ gia sư cần được duyệt trước khi nhận lớp');
    if (await this.payments.hasOverdue(userId)) throw forbidden('Bạn có phí kết nối quá hạn. Vui lòng thanh toán để tiếp tục nhận lớp mới.');
    return t;
  }

  async feed(userId: string) {
    await this.assertApprovedTutor(userId);
    const results = await this.matching.feedForTutor(userId);
    const names = await this.catalog.lookup();
    const wardCodes = [...new Set(results.map((r) => r.request.wardCode).filter((x): x is number => !!x))];
    const wards = new Map((await this.prisma.ward.findMany({ where: { code: { in: wardCodes } } })).map((w) => [w.code, w.name]));
    const counts = await this.prisma.requestApplication.groupBy({
      by: ['requestId'], where: { requestId: { in: results.map((r) => r.request.id) } }, _count: true,
    });
    const countMap = new Map(counts.map((c) => [c.requestId, c._count]));
    return results.slice(0, 50).map(({ request, match }) => ({
      ...this.present(request, names, request.wardCode ? wards.get(request.wardCode) ?? null : null),
      applicants: countMap.get(request.id) ?? 0,
      matchScore: match.score,
      matchReasons: match.reasons,
    }));
  }

  async apply(userId: string, requestId: string, input: { message: string; proposedRate: number }) {
    await this.assertApprovedTutor(userId);
    const r = await this.prisma.learningRequest.findUnique({ where: { id: requestId } });
    if (!r || r.status !== 'OPEN' || r.isDirect || r.expiresAt < new Date()) throw badRequest('Yêu cầu không còn nhận ứng tuyển');
    if (r.createdById === userId) throw badRequest('Không thể ứng tuyển yêu cầu của chính mình');
    const pending = await this.prisma.requestApplication.count({ where: { tutorId: userId, status: 'PENDING' } });
    if (pending >= MAX_PENDING_APPLICATIONS) throw badRequest(`Bạn đang có ${pending} ứng tuyển chờ phản hồi. Hãy đợi kết quả trước khi ứng tuyển thêm.`);
    // Chỉ cho ứng tuyển khi thật sự phù hợp (đúng lớp, khu vực, lịch, học phí): tránh spam cho phụ huynh
    const feed = await this.matching.feedForTutor(userId);
    if (!feed.some((f) => f.request.id === requestId)) {
      throw badRequest('Hồ sơ của bạn chưa phù hợp yêu cầu này (cấp lớp, khu vực, lịch rảnh hoặc học phí)');
    }
    if (input.proposedRate > r.budgetMax * 1.2) throw badRequest('Học phí đề xuất vượt quá ngân sách của phụ huynh');
    const names = await this.catalog.lookup();
    await this.prisma.$transaction(async (tx) => {
      const app = await tx.requestApplication.create({
        data: {
          requestId, tutorId: userId, origin: 'TUTOR_APPLIED', message: input.message,
          proposedRate: input.proposedRate, tutorConfirmedAt: new Date(),
        },
      });
      await this.messaging.createForApplication(tx, app.id, [r.createdById, userId], `Gia sư đã ứng tuyển:\n\n"${input.message}"`);
      await this.notifications.notify(tx, r.createdById, {
        type: 'application.received',
        title: 'Có gia sư ứng tuyển yêu cầu của bạn',
        body: `${names.subjects.get(r.subjectId)} ${names.grades.get(r.gradeLevelId)} — học phí đề xuất ${formatVnd(input.proposedRate)}/giờ.`,
        link: `/phu-huynh/yeu-cau/${r.id}`,
      });
    });
    return { ok: true };
  }

  private async getTutorApplication(userId: string, applicationId: string) {
    const app = await this.prisma.requestApplication.findUnique({ where: { id: applicationId }, include: { request: true, conversation: true } });
    if (!app || app.tutorId !== userId) throw notFound('Ứng tuyển');
    return app;
  }

  async tutorConfirm(userId: string, applicationId: string, input: { message?: string; proposedRate?: number }) {
    await this.assertApprovedTutor(userId);
    const app = await this.getTutorApplication(userId, applicationId);
    if (app.status !== 'PENDING' || app.tutorConfirmedAt) throw badRequest('Lời mời không còn chờ xác nhận');
    if (app.request.status !== 'OPEN') throw badRequest('Yêu cầu không còn mở');
    await this.prisma.$transaction(async (tx) => {
      await tx.requestApplication.update({
        where: { id: app.id },
        data: { tutorConfirmedAt: new Date(), message: input.message ?? null, proposedRate: input.proposedRate ?? null, expiresAt: null },
      });
      await tx.tutorProfile.update({ where: { userId }, data: { applicationsAnswered: { increment: 1 } } });
      if (app.conversation) {
        await this.messaging.systemMessage(tx, app.conversation.id,
          `Gia sư đã nhận lời.${input.message ? `\n\n"${input.message}"` : ''} Phụ huynh có thể chọn giờ học thử.`);
      }
      await this.notifications.notify(tx, app.request.createdById, {
        type: 'application.confirmed', title: 'Gia sư đã nhận lời', body: 'Hãy chọn thời gian học thử phù hợp.',
        link: `/phu-huynh/yeu-cau/${app.requestId}`,
      });
    });
    return { ok: true };
  }

  async tutorDecline(userId: string, applicationId: string) {
    const app = await this.getTutorApplication(userId, applicationId);
    if (app.status !== 'PENDING') throw badRequest('Ứng tuyển không còn hiệu lực');
    const wasInvitation = !app.tutorConfirmedAt;
    await this.prisma.$transaction(async (tx) => {
      await tx.requestApplication.update({
        where: { id: app.id },
        data: { status: wasInvitation ? 'DECLINED' : 'WITHDRAWN', respondedAt: new Date() },
      });
      if (wasInvitation) await tx.tutorProfile.update({ where: { userId }, data: { applicationsAnswered: { increment: 1 } } });
      if (app.conversation) await this.messaging.systemMessage(tx, app.conversation.id, 'Gia sư không thể nhận lớp này.');
      await this.notifications.notify(tx, app.request.createdById, {
        type: 'application.tutor_declined', title: 'Gia sư không thể nhận lớp',
        body: app.request.isDirect ? 'Learnly đã chuyển yêu cầu của bạn thành tin tìm gia sư và gợi ý gia sư khác.' : 'Xem các gia sư khác phù hợp với yêu cầu của bạn.',
        link: `/phu-huynh/yeu-cau/${app.requestId}`,
      });
      if (app.request.isDirect) await tx.learningRequest.update({ where: { id: app.requestId }, data: { isDirect: false } });
    });
    if (app.request.isDirect && app.request.status === 'OPEN') await this.matching.computeForRequest(app.requestId);
    return { ok: true };
  }

  async myApplications(userId: string) {
    const apps = await this.prisma.requestApplication.findMany({
      where: { tutorId: userId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: {
        request: { include: { createdBy: { select: { fullName: true } } } },
        conversation: { select: { id: true } },
        engagement: { select: { id: true, status: true } },
      },
    });
    const names = await this.catalog.lookup();
    const wardCodes = [...new Set(apps.map((a) => a.request.wardCode).filter((x): x is number => !!x))];
    const wards = new Map((await this.prisma.ward.findMany({ where: { code: { in: wardCodes } } })).map((w) => [w.code, w.name]));
    return apps.map((a) => ({
      id: a.id, origin: a.origin, status: a.status, message: a.message, inviteMessage: a.inviteMessage,
      proposedRate: a.proposedRate, tutorConfirmed: !!a.tutorConfirmedAt, expiresAt: a.expiresAt, createdAt: a.createdAt,
      conversationId: a.conversation?.id ?? null, engagement: a.engagement,
      parentName: a.request.createdBy.fullName,
      request: this.present(a.request, names, a.request.wardCode ? wards.get(a.request.wardCode) ?? null : null),
    }));
  }

  // ================= Admin =================

  async adminPropose(adminId: string, requestId: string, tutorId: string, message?: string) {
    const r = await this.prisma.learningRequest.findUnique({ where: { id: requestId } });
    if (!r || r.status !== 'OPEN') throw badRequest('Yêu cầu không còn mở');
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId: tutorId } });
    if (!t || t.status !== 'APPROVED') throw badRequest('Gia sư chưa được duyệt');
    const exists = await this.prisma.requestApplication.findUnique({ where: { requestId_tutorId: { requestId, tutorId } } });
    if (exists) throw conflict('Gia sư đã có trong danh sách của yêu cầu này');
    await this.prisma.$transaction((tx) => this.createInvitation(tx, r, tutorId, 'ADMIN_PROPOSED', adminId, message));
    return { ok: true };
  }

  /** Dùng cho admin: chấm điểm 1 gia sư bất kỳ với 1 nhu cầu (giải thích vì sao phù hợp/không). */
  async explainFit(requestId: string, tutorId: string) {
    const r = await this.prisma.learningRequest.findUniqueOrThrow({ where: { id: requestId } });
    const t = await this.prisma.tutorProfile.findUniqueOrThrow({
      where: { userId: tutorId },
      include: { subjects: { where: { subjectId: r.subjectId } }, goalTags: true, availability: true, areas: r.wardCode ? { where: { wardCode: r.wardCode } } : { take: 0 } },
    });
    const names = await this.catalog.lookup();
    return scoreTutor(this.matching.toRequestInput(r), {
      id: t.userId, hourlyRate: t.hourlyRate, yearsExperience: t.yearsExperience, teachesOnline: t.teachesOnline,
      teachesOffline: t.teachesOffline, servesWard: t.areas.length > 0, gradeLevelIds: t.subjects.map((s) => s.gradeLevelId),
      goalTagIds: t.goalTags.map((g) => g.goalTagId), availability: t.availability, ratingAvg: t.ratingAvg, ratingCount: t.ratingCount,
      completedSessions: t.completedSessions, verifiedBadges: t.verifiedBadges, lateCancelCount: t.lateCancelCount,
      responseRate: t.applicationsTotal >= 3 ? t.applicationsAnswered / t.applicationsTotal : null, gender: t.gender,
    }, names.goals);
  }
}
