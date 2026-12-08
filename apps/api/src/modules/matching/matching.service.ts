import { Injectable } from '@nestjs/common';
import { LearningRequest, Prisma } from '@prisma/client';
import { subtractBusy, vnDateIso, WeeklySlot } from '@learnly/shared';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { matchingMetrics, SuggestionOutcome } from './metrics';
import { ALGORITHM_VERSION, rankWithDiversity, RequestForMatching, scoreTutor, TutorForMatching } from './scoring';

const tutorInclude = (subjectId: string, wardCode: number | null) => ({
  subjects: { where: { subjectId } },
  goalTags: true,
  availability: true,
  areas: wardCode ? { where: { wardCode } } : { take: 0 },
});

/** Đủ rộng để không bỏ sót người phù hợp; chấm điểm là hàm thuần nên vài nghìn ứng viên vẫn nhanh. */
const MAX_CANDIDATES = 2000;
const BUDGET_TOLERANCE = 0.2;

type Busy = { dayOfWeek: number; startMinute: number; endMinute: number };

@Injectable()
export class MatchingService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogService) {}

  toRequestInput(r: LearningRequest): RequestForMatching {
    return {
      subjectId: r.subjectId, gradeLevelId: r.gradeLevelId, goalTagIds: r.goalTagIds, mode: r.mode, wardCode: r.wardCode,
      budgetMin: r.budgetMin, budgetMax: r.budgetMax, sessionsPerWeek: r.sessionsPerWeek, sessionMinutes: r.sessionMinutes,
      preferredSlots: r.preferredSlots as unknown as WeeklySlot[], tutorGenderPref: r.tutorGenderPref === 'OTHER' ? null : r.tutorGenderPref,
    };
  }

  private toTutorInput(t: {
    userId: string; hourlyRate: number; yearsExperience: number; teachesOnline: boolean; teachesOffline: boolean;
    ratingAvg: number; ratingCount: number; completedSessions: number; verifiedBadges: string[]; lateCancelCount: number;
    applicationsTotal: number; applicationsAnswered: number; gender: 'MALE' | 'FEMALE' | 'OTHER' | null;
    subjects: { gradeLevelId: string }[]; goalTags: { goalTagId: string }[]; availability: WeeklySlot[]; areas: unknown[];
    provinceCode: number | null;
  }, ctx: { requestProvince: number | null; busy?: Busy[]; pendingInvites?: number }): TutorForMatching {
    return {
      id: t.userId, hourlyRate: t.hourlyRate, yearsExperience: t.yearsExperience, teachesOnline: t.teachesOnline,
      teachesOffline: t.teachesOffline, servesWard: t.areas.length > 0, gradeLevelIds: t.subjects.map((s) => s.gradeLevelId),
      servesProvince: ctx.requestProvince != null && t.provinceCode === ctx.requestProvince,
      pendingInvites: ctx.pendingInvites ?? 0,
      // Lịch rảnh thực: trừ các lớp cố định gia sư đang dạy
      goalTagIds: t.goalTags.map((g) => g.goalTagId), availability: subtractBusy(t.availability, ctx.busy ?? []), ratingAvg: t.ratingAvg,
      ratingCount: t.ratingCount, completedSessions: t.completedSessions, verifiedBadges: t.verifiedBadges,
      lateCancelCount: t.lateCancelCount, gender: t.gender,
      responseRate: t.applicationsTotal >= 3 ? t.applicationsAnswered / t.applicationsTotal : null,
    };
  }

  /** Khung giờ cố định hằng tuần của các lớp đang dạy, theo gia sư. */
  async busyByTutor(tutorIds: string[]): Promise<Map<string, Busy[]>> {
    const map = new Map<string, Busy[]>();
    if (!tutorIds.length) return map;
    const today = new Date(`${vnDateIso(new Date())}T00:00:00Z`);
    const rows = await this.prisma.engagementSchedule.findMany({
      where: {
        engagement: { tutorId: { in: tutorIds }, status: { in: ['ACTIVE', 'PAUSED'] } },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      select: { dayOfWeek: true, startMinute: true, durationMinutes: true, engagement: { select: { tutorId: true } } },
    });
    for (const r of rows) {
      const list = map.get(r.engagement.tutorId) ?? [];
      list.push({ dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, endMinute: r.startMinute + r.durationMinutes });
      map.set(r.engagement.tutorId, list);
    }
    return map;
  }

  /** Số lời mời của phụ huynh đang chờ từng gia sư trả lời. */
  private async pendingInvitesByTutor(tutorIds: string[]): Promise<Map<string, number>> {
    if (!tutorIds.length) return new Map();
    const rows = await this.prisma.requestApplication.groupBy({
      by: ['tutorId'],
      where: { tutorId: { in: tutorIds }, status: 'PENDING', tutorConfirmedAt: null, origin: { in: ['PARENT_INVITED', 'ADMIN_PROPOSED'] } },
      _count: { _all: true },
    });
    return new Map(rows.map((r) => [r.tutorId, r._count._all]));
  }

  /** Gia sư đã bị loại khỏi nhu cầu này (từ chối/rút) hoặc đã học thử không thành với học sinh này. */
  private async excludedTutorIds(request: LearningRequest) {
    const [apps, failedTrials] = await Promise.all([
      this.prisma.requestApplication.findMany({ where: { requestId: request.id }, select: { tutorId: true } }),
      this.prisma.engagement.findMany({
        where: { studentId: request.studentId, subjectId: request.subjectId, status: 'CANCELLED' },
        select: { tutorId: true },
      }),
    ]);
    return new Set([request.createdById, ...apps.map((a) => a.tutorId), ...failedTrials.map((e) => e.tutorId)]);
  }

  /** Tính và lưu đề xuất cho một nhu cầu. Lưu breakdown để sau này đo & cải thiện thuật toán. */
  async computeForRequest(requestId: string, limit = 8) {
    const request = await this.prisma.learningRequest.findUniqueOrThrow({ where: { id: requestId } });
    const excluded = await this.excludedTutorIds(request);
    // Lọc sẵn trong DB những điều kiện cứng để giới hạn số ứng viên không cắt mất người phù hợp
    const area: Prisma.TutorProfileWhereInput = request.mode === 'ONLINE'
      ? { teachesOnline: true }
      : request.mode === 'OFFLINE'
        ? { teachesOffline: true, provinceCode: request.provinceCode ?? -1 }
        : { OR: [{ teachesOnline: true }, { teachesOffline: true, provinceCode: request.provinceCode ?? -1 }] };
    const candidates = await this.prisma.tutorProfile.findMany({
      where: {
        status: 'APPROVED',
        isAcceptingStudents: true,
        user: { status: 'ACTIVE' },
        userId: { notIn: [...excluded] },
        subjects: { some: { subjectId: request.subjectId, gradeLevelId: request.gradeLevelId } },
        hourlyRate: { lte: Math.floor(request.budgetMax * (1 + BUDGET_TOLERANCE)) },
        ...area,
      },
      include: tutorInclude(request.subjectId, request.wardCode),
      // Có thứ tự ổn định trước khi giới hạn: ưu tiên người có uy tín, rồi người mới duyệt
      orderBy: [{ ratingCount: 'desc' }, { completedSessions: 'desc' }, { approvedAt: 'desc' }],
      take: MAX_CANDIDATES,
    });
    const ids = candidates.map((c) => c.userId);
    const [busy, pending] = await Promise.all([this.busyByTutor(ids), this.pendingInvitesByTutor(ids)]);
    const names = await this.catalog.lookup();
    const input = this.toRequestInput(request);
    const ranked = rankWithDiversity(candidates.map((c) => scoreTutor(input, this.toTutorInput(c, {
      requestProvince: request.provinceCode, busy: busy.get(c.userId), pendingInvites: pending.get(c.userId),
    }), names.goals)), limit);

    await this.prisma.$transaction(async (tx) => {
      // Xóa mọi đề xuất chưa được mời (kể cả của phiên bản thuật toán cũ) để danh sách hiển thị không trùng lặp
      await tx.matchSuggestion.deleteMany({ where: { requestId, invitedAt: null } });
      for (const [i, r] of ranked.entries()) {
        await tx.matchSuggestion.upsert({
          where: { requestId_tutorId_algorithmVersion: { requestId, tutorId: r.tutorId, algorithmVersion: ALGORITHM_VERSION } },
          update: { score: r.score, rank: i + 1, breakdown: { ...r.breakdown, loadFactor: r.loadFactor }, reasons: r.reasons },
          create: { requestId, tutorId: r.tutorId, score: r.score, rank: i + 1, breakdown: { ...r.breakdown, loadFactor: r.loadFactor }, reasons: r.reasons, algorithmVersion: ALGORITHM_VERSION },
        });
      }
    });
    return ranked;
  }

  /** Chất lượng đề xuất trong `days` ngày qua: phụ huynh có mời, học thử, học tiếp người được đề xuất không. */
  async metrics(days = 90) {
    const since = new Date(Date.now() - days * 86400_000);
    const suggestions = await this.prisma.matchSuggestion.findMany({
      where: { createdAt: { gte: since } },
      select: { requestId: true, tutorId: true, rank: true, breakdown: true, algorithmVersion: true, invitedAt: true },
    });
    const engagements = suggestions.length ? await this.prisma.engagement.findMany({
      where: { requestId: { in: [...new Set(suggestions.map((s) => s.requestId))] } },
      select: { requestId: true, tutorId: true, status: true, startedAt: true },
    }) : [];
    const byPair = new Map(engagements.map((e) => [`${e.requestId}:${e.tutorId}`, e]));
    const rows: SuggestionOutcome[] = suggestions.map((s) => {
      const e = byPair.get(`${s.requestId}:${s.tutorId}`);
      const continued = !!e?.startedAt || (!!e && ['ACTIVE', 'PAUSED', 'ENDED'].includes(e.status));
      return {
        version: s.algorithmVersion, rank: s.rank, breakdown: (s.breakdown ?? {}) as SuggestionOutcome['breakdown'],
        invited: !!s.invitedAt, trialBooked: !!e, continued,
        trialDecided: continued || e?.status === 'CANCELLED',
      };
    });
    return { days, ...matchingMetrics(rows) };
  }

  /** Chấm điểm 1 gia sư bất kỳ với 1 nhu cầu — cùng đường tính với đề xuất thật, để admin giải thích được kết quả. */
  async explainFit(requestId: string, tutorId: string) {
    const r = await this.prisma.learningRequest.findUniqueOrThrow({ where: { id: requestId } });
    const t = await this.prisma.tutorProfile.findUniqueOrThrow({ where: { userId: tutorId }, include: tutorInclude(r.subjectId, r.wardCode) });
    const [busy, pending, names] = await Promise.all([this.busyByTutor([tutorId]), this.pendingInvitesByTutor([tutorId]), this.catalog.lookup()]);
    return scoreTutor(this.toRequestInput(r), this.toTutorInput(t, {
      requestProvince: r.provinceCode, busy: busy.get(tutorId), pendingInvites: pending.get(tutorId),
    }), names.goals);
  }

  /**
   * Nhu cầu đang mở phù hợp với một gia sư (bảng tin "Lớp phù hợp với bạn").
   * Dùng chung hàm chấm điểm nên gia sư thấy đúng những lớp mà họ có khả năng được chọn.
   */
  async feedForTutor(tutorId: string) {
    const tutor = await this.prisma.tutorProfile.findUniqueOrThrow({
      where: { userId: tutorId },
      include: { subjects: true, goalTags: true, availability: true, areas: true },
    });
    if (tutor.status !== 'APPROVED' || !tutor.subjects.length) return [];
    const pairs = tutor.subjects.map((s) => ({ subjectId: s.subjectId, gradeLevelId: s.gradeLevelId }));
    const requests = await this.prisma.learningRequest.findMany({
      where: {
        status: 'OPEN',
        isDirect: false,
        expiresAt: { gt: new Date() },
        createdById: { not: tutorId },
        OR: pairs,
        applications: { none: { tutorId } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = await this.catalog.lookup();
    const wardSet = new Set(tutor.areas.map((a) => a.wardCode));
    const busy = (await this.busyByTutor([tutorId])).get(tutorId) ?? [];
    const results = [];
    for (const r of requests) {
      const input = this.toTutorInput({
        ...tutor,
        subjects: tutor.subjects.filter((s) => s.subjectId === r.subjectId),
        areas: r.wardCode && wardSet.has(r.wardCode) ? [r.wardCode] : [],
      }, { requestProvince: r.provinceCode, busy });
      const score = scoreTutor(this.toRequestInput(r), input, names.goals);
      if (score.eligible) results.push({ request: r, match: score });
    }
    return results.sort((a, b) => b.match.score - a.match.score);
  }
}
