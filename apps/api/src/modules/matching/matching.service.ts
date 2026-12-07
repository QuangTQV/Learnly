import { Injectable } from '@nestjs/common';
import { LearningRequest } from '@prisma/client';
import { WeeklySlot } from '@learnly/shared';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { ALGORITHM_VERSION, rankWithDiversity, RequestForMatching, scoreTutor, TutorForMatching } from './scoring';

const tutorInclude = (subjectId: string, wardCode: number | null) => ({
  subjects: { where: { subjectId } },
  goalTags: true,
  availability: true,
  areas: wardCode ? { where: { wardCode } } : { take: 0 },
});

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
  }): TutorForMatching {
    return {
      id: t.userId, hourlyRate: t.hourlyRate, yearsExperience: t.yearsExperience, teachesOnline: t.teachesOnline,
      teachesOffline: t.teachesOffline, servesWard: t.areas.length > 0, gradeLevelIds: t.subjects.map((s) => s.gradeLevelId),
      goalTagIds: t.goalTags.map((g) => g.goalTagId), availability: t.availability, ratingAvg: t.ratingAvg,
      ratingCount: t.ratingCount, completedSessions: t.completedSessions, verifiedBadges: t.verifiedBadges,
      lateCancelCount: t.lateCancelCount, gender: t.gender,
      responseRate: t.applicationsTotal >= 3 ? t.applicationsAnswered / t.applicationsTotal : null,
    };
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
    const candidates = await this.prisma.tutorProfile.findMany({
      where: {
        status: 'APPROVED',
        isAcceptingStudents: true,
        user: { status: 'ACTIVE' },
        userId: { notIn: [...excluded] },
        subjects: { some: { subjectId: request.subjectId, gradeLevelId: request.gradeLevelId } },
      },
      include: tutorInclude(request.subjectId, request.wardCode),
      take: 500,
    });
    const names = await this.catalog.lookup();
    const input = this.toRequestInput(request);
    const ranked = rankWithDiversity(candidates.map((c) => scoreTutor(input, this.toTutorInput(c), names.goals)), limit);

    await this.prisma.$transaction(async (tx) => {
      await tx.matchSuggestion.deleteMany({ where: { requestId, algorithmVersion: ALGORITHM_VERSION, invitedAt: null } });
      for (const [i, r] of ranked.entries()) {
        await tx.matchSuggestion.upsert({
          where: { requestId_tutorId_algorithmVersion: { requestId, tutorId: r.tutorId, algorithmVersion: ALGORITHM_VERSION } },
          update: { score: r.score, rank: i + 1, breakdown: r.breakdown, reasons: r.reasons },
          create: { requestId, tutorId: r.tutorId, score: r.score, rank: i + 1, breakdown: r.breakdown, reasons: r.reasons, algorithmVersion: ALGORITHM_VERSION },
        });
      }
    });
    return ranked;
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
    const results = [];
    for (const r of requests) {
      const input = this.toTutorInput({
        ...tutor,
        subjects: tutor.subjects.filter((s) => s.subjectId === r.subjectId),
        areas: r.wardCode && wardSet.has(r.wardCode) ? [r.wardCode] : [],
      });
      const score = scoreTutor(this.toRequestInput(r), input, names.goals);
      if (score.eligible) results.push({ request: r, match: score });
    }
    return results.sort((a, b) => b.match.score - a.match.score);
  }
}
