import { Injectable } from '@nestjs/common';
import { CaseStatus, Prisma, TutorStatus } from '@prisma/client';
import { CONNECTION_FEE, normalizePhoneVN } from '@learnly/shared';
import { AuditService } from '../../common/audit.service';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { RequestsService } from '../requests/requests.service';
import { TutorProfileService } from '../tutors/tutor-profile.service';
import { TutorPublicService } from '../tutors/tutor-public.service';
import { recomputeTutorStats } from '../tutors/tutor-stats';

/** Ảnh CCCD bị xóa khỏi hệ thống sau N ngày kể từ khi xác minh (chỉ giữ kết quả xác minh). */
const IDENTITY_FILE_RETENTION_DAYS = 30;
const QUALIFICATION_TYPES = ['DEGREE', 'STUDENT_CARD', 'TEACHING_CERT', 'LANGUAGE_CERT', 'TRANSCRIPT', 'AWARD'];
const HELP_AFTER_HOURS = 24;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
    private readonly payments: PaymentsService,
    private readonly requests: RequestsService,
    private readonly tutorProfile: TutorProfileService,
    private readonly tutorPublic: TutorPublicService,
  ) {}

  // ================= Tổng quan =================

  needsHelpWhere(): Prisma.LearningRequestWhereInput {
    return {
      status: 'OPEN',
      isDirect: false,
      createdAt: { lt: new Date(Date.now() - HELP_AFTER_HOURS * 3600_000) },
    };
  }

  async requestsNeedingHelp() {
    const candidates = await this.prisma.learningRequest.findMany({
      where: this.needsHelpWhere(),
      include: { applications: { where: { status: 'PENDING', tutorConfirmedAt: { not: null } }, select: { id: true } }, createdBy: { select: { fullName: true, phone: true } } },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return candidates.filter((r) => r.applications.length < 3);
  }

  async overview() {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86400_000);
    const monthAgo = new Date(now.getTime() - 30 * 86400_000);
    const [
      pendingTutors, openDisputes, openReports, overdueOrders, pendingReviews, stuckSessions, needHelp,
      requests30, matched30, trials30, active30, activeNow, approvedTutors, newTutors30, tutorsWithClass, revenue30,
    ] = await Promise.all([
      this.prisma.tutorProfile.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.dispute.count({ where: { status: 'OPEN' } }),
      this.prisma.report.count({ where: { status: 'OPEN' } }),
      this.prisma.order.count({ where: { status: 'PENDING', dueAt: { lt: now } } }),
      this.prisma.review.count({ where: { status: 'PENDING_MODERATION' } }),
      this.prisma.lessonSession.count({ where: { status: 'SCHEDULED', endsAt: { lt: new Date(now.getTime() - 72 * 3600_000) } } }),
      this.requestsNeedingHelp().then((r) => r.length),
      this.prisma.learningRequest.count({ where: { createdAt: { gt: monthAgo } } }),
      this.prisma.learningRequest.count({ where: { createdAt: { gt: monthAgo }, applications: { some: { tutorConfirmedAt: { not: null } } } } }),
      this.prisma.engagement.count({ where: { createdAt: { gt: monthAgo } } }),
      this.prisma.engagement.count({ where: { createdAt: { gt: monthAgo }, startedAt: { not: null } } }),
      this.prisma.engagement.count({ where: { status: 'ACTIVE' } }),
      this.prisma.tutorProfile.count({ where: { status: 'APPROVED' } }),
      this.prisma.tutorProfile.count({ where: { status: 'APPROVED', approvedAt: { gt: monthAgo } } }),
      this.prisma.engagement.groupBy({ by: ['tutorId'], where: { startedAt: { not: null } } }).then((g) => g.length),
      this.prisma.order.aggregate({ where: { status: 'PAID', paidAt: { gt: monthAgo } }, _sum: { amount: true } }),
    ]);

    // North Star: số buổi học hoàn thành mỗi tuần (8 tuần gần nhất)
    const weekly = await this.prisma.$queryRaw<{ week: Date; count: bigint }[]>`
      SELECT date_trunc('week', "startsAt" + interval '7 hours') AS week, count(*) AS count
      FROM lesson_sessions WHERE status = 'COMPLETED' AND "startsAt" > now() - interval '56 days'
      GROUP BY 1 ORDER BY 1`;
    const reviewTimes = await this.prisma.$queryRaw<{ hours: number | null }[]>`
      SELECT avg(extract(epoch FROM ("approvedAt" - "submittedAt")) / 3600)::float AS hours
      FROM tutor_profiles WHERE "approvedAt" > now() - interval '30 days' AND "submittedAt" IS NOT NULL`;
    const completedThisWeek = await this.prisma.lessonSession.count({ where: { status: 'COMPLETED', startsAt: { gt: weekAgo, lt: now } } });

    return {
      queues: { pendingTutors, needHelp, openDisputes, openReports, overdueOrders, pendingReviews, stuckSessions },
      northStar: { completedThisWeek, weekly: weekly.map((w) => ({ week: w.week, count: Number(w.count) })) },
      funnel30d: {
        requests: requests30,
        gotConfirmedTutor: matched30,
        trialBooked: trials30,
        becameActive: active30,
        trialToActiveRate: trials30 ? active30 / trials30 : null,
      },
      supply: { approvedTutors, newTutors30, tutorsEverActivated: tutorsWithClass, avgReviewHours: reviewTimes[0]?.hours ?? null },
      activeEngagements: activeNow,
      revenue30d: revenue30._sum.amount ?? 0,
    };
  }

  // ================= Duyệt gia sư =================

  async listTutors(status?: TutorStatus, q?: string) {
    const phone = q ? normalizePhoneVN(q) : null;
    const tutors = await this.prisma.tutorProfile.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(q ? { OR: [{ user: { fullName: { contains: q, mode: 'insensitive' } } }, ...(phone ? [{ user: { phone } }] : [])] } : {}),
      },
      include: { user: { select: { fullName: true, phone: true, status: true } }, credentials: { select: { status: true } } },
      orderBy: status === 'PENDING_REVIEW' ? { submittedAt: 'asc' } : { updatedAt: 'desc' },
      take: 100,
    });
    return tutors.map((t) => ({
      userId: t.userId, slug: t.slug, fullName: t.user.fullName, phone: t.user.phone, userStatus: t.user.status,
      status: t.status, submittedAt: t.submittedAt, approvedAt: t.approvedAt, headline: t.headline,
      pendingCredentials: t.credentials.filter((c) => c.status === 'PENDING').length,
      ratingAvg: t.ratingAvg, ratingCount: t.ratingCount, completedSessions: t.completedSessions, lateCancelCount: t.lateCancelCount,
    }));
  }

  async tutorDetail(userId: string) {
    const me = await this.tutorProfile.me(userId);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true, email: true, createdAt: true, status: true } });
    const names = await this.catalog.lookup();
    const wards = me.areas.length ? await this.prisma.ward.findMany({ where: { code: { in: me.areas.map((a) => a.wardCode) } } }) : [];
    const credentials = await this.prisma.tutorCredential.findMany({
      where: { tutorId: userId },
      include: { files: { include: { file: { select: { id: true, mimeType: true, deletedAt: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...me,
      user,
      subjectsText: me.subjects.map((s) => `${names.subjects.get(s.subjectId)} – ${names.grades.get(s.gradeLevelId)}`),
      provinceName: me.provinceCode ? names.provinces.get(me.provinceCode) : null,
      wardNames: wards.map((w) => w.name),
      credentials: credentials.map((c) => ({
        ...c, files: c.files.map((f) => ({ id: f.file.id, mimeType: f.file.mimeType, purged: !!f.file.deletedAt })),
      })),
    };
  }

  private async refreshBadges(tx: Tx, tutorId: string) {
    const verified = await tx.tutorCredential.findMany({ where: { tutorId, status: 'VERIFIED' }, select: { type: true } });
    await tx.tutorProfile.update({ where: { userId: tutorId }, data: { verifiedBadges: [...new Set(verified.map((v) => v.type))] } });
  }

  async reviewCredential(adminId: string, credentialId: string, verdict: 'VERIFIED' | 'REJECTED', reason?: string) {
    const c = await this.prisma.tutorCredential.findUnique({ where: { id: credentialId }, include: { files: true } });
    if (!c) throw notFound('Giấy tờ');
    if (verdict === 'REJECTED' && !reason) throw badRequest('Cần ghi lý do từ chối để gia sư bổ sung');
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorCredential.update({
        where: { id: credentialId },
        data: { status: verdict, reviewedById: adminId, reviewedAt: new Date(), rejectReason: verdict === 'REJECTED' ? reason : null },
      });
      if (verdict === 'VERIFIED' && c.type === 'IDENTITY') {
        await tx.fileObject.updateMany({
          where: { id: { in: c.files.map((f) => f.fileId) } },
          data: { purgeAfter: new Date(Date.now() + IDENTITY_FILE_RETENTION_DAYS * 86400_000) },
        });
      }
      await this.refreshBadges(tx, c.tutorId);
      await this.audit.log({ actorId: adminId, action: `credential.${verdict.toLowerCase()}`, entityType: 'credential', entityId: credentialId, data: { reason } }, tx);
      if (verdict === 'REJECTED') {
        await this.notifications.notify(tx, c.tutorId, {
          type: 'credential.rejected', title: 'Giấy tờ cần bổ sung', body: `${c.title}: ${reason}`, link: '/gia-su-panel/ho-so',
        });
      }
    });
    return { ok: true };
  }

  async approveTutor(adminId: string, userId: string) {
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId }, include: { credentials: true } });
    if (!t) throw notFound('Gia sư');
    if (!['PENDING_REVIEW', 'REJECTED', 'SUSPENDED'].includes(t.status)) throw badRequest('Hồ sơ không ở trạng thái chờ duyệt');
    const verified = t.credentials.filter((c) => c.status === 'VERIFIED');
    if (!verified.some((c) => c.type === 'IDENTITY')) throw badRequest('Cần xác minh giấy tờ tùy thân trước khi duyệt');
    if (!verified.some((c) => QUALIFICATION_TYPES.includes(c.type))) throw badRequest('Cần xác minh ít nhất một bằng cấp/chứng chỉ/thẻ SV');
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorProfile.update({ where: { userId }, data: { status: 'APPROVED', approvedAt: t.approvedAt ?? new Date(), reviewNote: null } });
      await this.audit.log({ actorId: adminId, action: 'tutor.approve', entityType: 'tutor', entityId: userId }, tx);
      await this.notifications.notify(tx, userId, {
        type: 'tutor.approved', title: 'Hồ sơ của bạn đã được duyệt 🎉',
        body: 'Hồ sơ đã hiển thị với phụ huynh. Xem các lớp phù hợp và ứng tuyển ngay.', link: '/gia-su-panel/lop-moi',
      });
    });
    return { ok: true };
  }

  async rejectTutor(adminId: string, userId: string, reason: string) {
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId } });
    if (!t || t.status !== 'PENDING_REVIEW') throw badRequest('Hồ sơ không ở trạng thái chờ duyệt');
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorProfile.update({ where: { userId }, data: { status: 'REJECTED', reviewNote: reason } });
      await this.audit.log({ actorId: adminId, action: 'tutor.reject', entityType: 'tutor', entityId: userId, data: { reason } }, tx);
      await this.notifications.notify(tx, userId, {
        type: 'tutor.rejected', title: 'Hồ sơ cần bổ sung trước khi duyệt', body: reason, link: '/gia-su-panel/ho-so',
      });
    });
    return { ok: true };
  }

  async suspendTutor(adminId: string, userId: string, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorProfile.update({ where: { userId }, data: { status: 'SUSPENDED', reviewNote: reason } });
      await this.audit.log({ actorId: adminId, action: 'tutor.suspend', entityType: 'tutor', entityId: userId, data: { reason } }, tx);
      await this.notifications.notify(tx, userId, {
        type: 'tutor.suspended', title: 'Hồ sơ gia sư tạm thời bị ẩn', body: `${reason}. Liên hệ Learnly để được hỗ trợ.`, link: '/gia-su-panel/ho-so',
      });
    });
    return { ok: true };
  }

  // ================= Ghép tay =================

  async requestDetail(id: string) {
    const r = await this.prisma.learningRequest.findUnique({
      where: { id },
      include: {
        createdBy: { select: { fullName: true, phone: true } },
        student: { select: { fullName: true } },
        applications: { include: { tutor: { include: { user: { select: { fullName: true } } } } } },
      },
    });
    if (!r) throw notFound('Yêu cầu');
    const names = await this.catalog.lookup();
    const ward = r.wardCode ? await this.prisma.ward.findUnique({ where: { code: r.wardCode } }) : null;
    // Ứng viên: mọi gia sư đã duyệt dạy đúng môn + lớp, kèm giải thích phù hợp/không phù hợp
    const pool = await this.prisma.tutorProfile.findMany({
      where: { status: 'APPROVED', subjects: { some: { subjectId: r.subjectId, gradeLevelId: r.gradeLevelId } } },
      select: { userId: true },
      take: 100,
    });
    const applied = new Set(r.applications.map((a) => a.tutorId));
    const fits = await Promise.all(pool.filter((p) => !applied.has(p.userId)).map(async (p) => ({ tutorId: p.userId, fit: await this.requests.explainFit(id, p.userId) })));
    const cards = new Map((await this.tutorPublic.cards(fits.map((f) => f.tutorId))).map((c) => [c.id, c]));
    return {
      ...this.requests.present(r, names, ward?.name ?? null),
      parent: r.createdBy,
      studentName: r.student.fullName,
      addressDetail: r.addressDetail,
      applications: r.applications.map((a) => ({ id: a.id, tutorName: a.tutor.user.fullName, origin: a.origin, status: a.status, tutorConfirmed: !!a.tutorConfirmedAt })),
      candidates: fits
        .sort((a, b) => Number(b.fit.eligible) - Number(a.fit.eligible) || b.fit.score - a.fit.score)
        .map((f) => ({ tutor: cards.get(f.tutorId), eligible: f.fit.eligible, rejectReason: f.fit.rejectReason, score: f.fit.score, reasons: f.fit.reasons })),
    };
  }

  async listRequests(filter: 'help' | 'open' | 'all') {
    const names = await this.catalog.lookup();
    const items = filter === 'help'
      ? await this.requestsNeedingHelp()
      : await this.prisma.learningRequest.findMany({
        where: filter === 'open' ? { status: 'OPEN' } : {},
        include: { applications: { where: { status: 'PENDING', tutorConfirmedAt: { not: null } }, select: { id: true } }, createdBy: { select: { fullName: true, phone: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
    return items.map((r) => ({
      id: r.id, status: r.status, createdAt: r.createdAt, subjectName: names.subjects.get(r.subjectId), gradeName: names.grades.get(r.gradeLevelId),
      mode: r.mode, provinceName: r.provinceCode ? names.provinces.get(r.provinceCode) : null, confirmedApplications: r.applications.length,
      parentName: r.createdBy.fullName, parentPhone: r.createdBy.phone, budgetMax: r.budgetMax,
    }));
  }

  // ================= Khiếu nại, báo cáo, đánh giá =================

  async listCases() {
    const [disputes, reports, reviews] = await Promise.all([
      this.prisma.dispute.findMany({
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100,
        include: { openedBy: { select: { fullName: true, phone: true } }, session: true, engagement: { select: { id: true, tutorId: true, payerUserId: true } } },
      }),
      this.prisma.report.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100, include: { reporter: { select: { fullName: true } } } }),
      this.prisma.review.findMany({ where: { status: 'PENDING_MODERATION' }, orderBy: { createdAt: 'asc' }, include: { author: { select: { fullName: true } }, tutor: { include: { user: { select: { fullName: true } } } } } }),
    ]);
    // Nội dung bị báo cáo để admin xem trực tiếp (có ghi audit khi xử lý)
    const messageIds = reports.filter((r) => r.targetType === 'MESSAGE').map((r) => r.targetId);
    const messages = new Map((await this.prisma.message.findMany({ where: { id: { in: messageIds } } })).map((m) => [m.id, m]));
    return {
      disputes,
      reports: reports.map((r) => ({ ...r, targetMessage: r.targetType === 'MESSAGE' ? messages.get(r.targetId) ?? null : null })),
      reviews: reviews.map((r) => ({ ...r, tutorName: r.tutor.user.fullName })),
    };
  }

  async resolveDispute(adminId: string, id: string, status: CaseStatus, resolution: string) {
    const d = await this.prisma.dispute.findUnique({ where: { id }, include: { session: true, engagement: true } });
    if (!d || d.status !== 'OPEN') throw badRequest('Khiếu nại không ở trạng thái mở');
    await this.prisma.$transaction(async (tx) => {
      await tx.dispute.update({ where: { id }, data: { status, resolution, resolvedById: adminId, resolvedAt: new Date() } });
      // Buổi bị khiếu nại "không diễn ra": chấp nhận → ghi nhận gia sư vắng; bác bỏ → coi như đã học
      if (d.session?.status === 'DISPUTED') {
        await tx.lessonSession.update({
          where: { id: d.session.id },
          data: status === 'RESOLVED' ? { status: 'NO_SHOW_TUTOR' } : { status: 'COMPLETED', completedAt: d.session.completedAt ?? new Date() },
        });
        await recomputeTutorStats(tx, d.engagement.tutorId);
      }
      await this.audit.log({ actorId: adminId, action: 'dispute.resolve', entityType: 'dispute', entityId: id, data: { status, resolution } }, tx);
      await this.notifications.notify(tx, [d.engagement.tutorId, d.engagement.payerUserId], {
        type: 'dispute.resolved', title: 'Khiếu nại đã được xử lý', body: resolution, link: `/lop-hoc/${d.engagementId}`,
      });
    });
    return { ok: true };
  }

  async resolveReport(adminId: string, id: string, status: CaseStatus, resolution: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.report.update({ where: { id }, data: { status, resolution, resolvedById: adminId, resolvedAt: new Date() } });
      await this.audit.log({ actorId: adminId, action: 'report.resolve', entityType: 'report', entityId: id, data: { status, resolution } }, tx);
    });
    return { ok: true };
  }

  async moderateReview(adminId: string, id: string, publish: boolean) {
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.review.update({ where: { id }, data: { status: publish ? 'PUBLISHED' : 'HIDDEN' } });
      await recomputeTutorStats(tx, r.tutorId);
      await this.audit.log({ actorId: adminId, action: publish ? 'review.publish' : 'review.hide', entityType: 'review', entityId: id }, tx);
    });
    return { ok: true };
  }

  // ================= Thanh toán =================

  async listOrders(status?: string) {
    const orders = await this.prisma.order.findMany({
      where: status ? { status: status as never } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { payer: { select: { fullName: true, phone: true } }, engagement: { select: { id: true, status: true, startedAt: true, endedAt: true, endedById: true, payerUserId: true } } },
    });
    return orders.map((o) => {
      const e = o.engagement;
      // Gợi ý hoàn phí: lớp kết thúc trong 14 ngày đầu do phụ huynh chủ động kết thúc
      const refundSuggested = o.status === 'PAID' && !!e?.startedAt && !!e.endedAt && e.endedById === e.payerUserId &&
        e.endedAt.getTime() - e.startedAt.getTime() < CONNECTION_FEE.refundWindowDays * 86400_000;
      return { ...o, refundSuggested };
    });
  }

  markOrderPaid(adminId: string, orderId: string, reference: string) {
    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId } }).then((o) =>
      this.payments.markPaid(orderId, { provider: 'manual', providerTxnId: reference || `manual-${o.orderCode}`, amount: o.amount, raw: { reference, by: adminId } }, adminId));
  }

  refundOrder(adminId: string, orderId: string, reason: string) {
    return this.payments.refund(orderId, reason, adminId);
  }

  // ================= Người dùng =================

  async listUsers(q?: string) {
    const phone = q ? normalizePhoneVN(q) : null;
    return this.prisma.user.findMany({
      where: q ? { OR: [{ fullName: { contains: q, mode: 'insensitive' } }, ...(phone ? [{ phone }] : [])] } : {},
      select: { id: true, fullName: true, phone: true, email: true, status: true, lockReason: true, createdAt: true, lastLoginAt: true, phoneVerifiedAt: true, roles: { select: { role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async setUserLock(adminId: string, userId: string, lock: boolean, reason?: string) {
    if (adminId === userId) throw badRequest('Không thể tự khóa tài khoản của mình');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { status: lock ? 'LOCKED' : 'ACTIVE', lockReason: lock ? reason : null } });
      if (lock) await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ actorId: adminId, action: lock ? 'user.lock' : 'user.unlock', entityType: 'user', entityId: userId, data: { reason } }, tx);
    });
    return { ok: true };
  }

  async auditTrail(entityType: string, entityId: string) {
    return this.prisma.auditLog.findMany({ where: { entityType, entityId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }
}
