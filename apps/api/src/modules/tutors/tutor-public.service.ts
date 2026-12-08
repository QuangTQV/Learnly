import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { addDaysIso, fromVnLocal, normalizeVi, TutorSearchInput, vnDateIso, bankNameMatches } from '@learnly/shared';
import { notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';

const PAGE_SIZE = 12;
/** Điểm trung bình Bayes: kéo hồ sơ có ít đánh giá về mức trung bình để không bị "1 đánh giá 5★ lên top". */
export const BAYES_PRIOR = { mean: 4.2, weight: 5 };
/** Đặt lịch học thử phải trước tối thiểu N giờ để gia sư kịp chuẩn bị. */
export const MIN_BOOKING_LEAD_HOURS = 12;

export function shortName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[parts.length - 1]} ${parts[0][0]}.`;
}

@Injectable()
export class TutorPublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
  ) {}

  async search(q: TutorSearchInput) {
    const where: Prisma.Sql[] = [Prisma.sql`t."status" = 'APPROVED'`, Prisma.sql`u."status" = 'ACTIVE'`, Prisma.sql`t."isAcceptingStudents"`];
    if (q.subjectId || q.gradeLevelId) {
      where.push(Prisma.sql`EXISTS (SELECT 1 FROM tutor_subjects s WHERE s."tutorId" = t."userId"
        ${q.subjectId ? Prisma.sql`AND s."subjectId" = ${q.subjectId}` : Prisma.empty}
        ${q.gradeLevelId ? Prisma.sql`AND s."gradeLevelId" = ${q.gradeLevelId}` : Prisma.empty})`);
    }
    if (q.mode === 'ONLINE') where.push(Prisma.sql`t."teachesOnline"`);
    if (q.mode === 'OFFLINE') where.push(Prisma.sql`t."teachesOffline"`);
    // Khu vực chỉ có ý nghĩa với học tại nhà; với online thì gia sư ở đâu cũng được
    if (q.mode !== 'ONLINE') {
      if (q.wardCode) {
        where.push(Prisma.sql`EXISTS (SELECT 1 FROM tutor_service_areas a WHERE a."tutorId" = t."userId" AND a."wardCode" = ${q.wardCode})`);
      } else if (q.provinceCode) {
        where.push(Prisma.sql`t."provinceCode" = ${q.provinceCode}`);
      }
    }
    if (q.minRate) where.push(Prisma.sql`t."hourlyRate" >= ${q.minRate}`);
    if (q.maxRate) where.push(Prisma.sql`t."hourlyRate" <= ${q.maxRate}`);
    if (q.tutorType) where.push(Prisma.sql`t."tutorType" = ${q.tutorType}::"TutorType"`);
    const terms = q.q ? normalizeVi(q.q).split(' ').filter((x) => x.length > 0).slice(0, 8) : [];
    for (const term of terms) where.push(Prisma.sql`t."searchText" LIKE ${'%' + term + '%'}`);

    const quality = Prisma.sql`((${BAYES_PRIOR.mean} * ${BAYES_PRIOR.weight} + t."ratingAvg" * t."ratingCount") / (${BAYES_PRIOR.weight} + t."ratingCount")
      + 0.15 * cardinality(t."verifiedBadges") + 0.1 * ln(1 + t."completedSessions"))`;
    const orderBy = {
      relevance: Prisma.sql`${quality} DESC, t."approvedAt" DESC`,
      rating: Prisma.sql`(${BAYES_PRIOR.mean} * ${BAYES_PRIOR.weight} + t."ratingAvg" * t."ratingCount") / (${BAYES_PRIOR.weight} + t."ratingCount") DESC`,
      price_asc: Prisma.sql`t."hourlyRate" ASC`,
      price_desc: Prisma.sql`t."hourlyRate" DESC`,
      newest: Prisma.sql`t."approvedAt" DESC`,
    }[q.sort];

    const whereSql = Prisma.join(where, ' AND ');
    const offset = (q.page - 1) * PAGE_SIZE;
    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<{ userId: string }[]>`
        SELECT t."userId" FROM tutor_profiles t JOIN users u ON u.id = t."userId"
        WHERE ${whereSql} ORDER BY ${orderBy}, t."userId" LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
      this.prisma.$queryRaw<{ count: bigint }[]>`
        SELECT count(*) FROM tutor_profiles t JOIN users u ON u.id = t."userId" WHERE ${whereSql}`,
    ]);
    const items = await this.cards(rows.map((r) => r.userId));
    return { items, total: Number(countRows[0].count), page: q.page, pageSize: PAGE_SIZE };
  }

  /** Dữ liệu cho sitemap/trang SEO: hồ sơ đã duyệt và độ phủ môn × tỉnh (chỉ tạo trang khi thực sự có gia sư). */
  async sitemap() {
    const visible = Prisma.sql`t."status" = 'APPROVED' AND u."status" = 'ACTIVE' AND t."isAcceptingStudents"`;
    const [tutors, coverage, online] = await Promise.all([
      this.prisma.$queryRaw<{ slug: string; updatedAt: Date }[]>`
        SELECT t.slug, t."updatedAt" FROM tutor_profiles t JOIN users u ON u.id = t."userId" WHERE ${visible} ORDER BY t."approvedAt" DESC LIMIT 45000`,
      this.prisma.$queryRaw<{ subjectId: string; provinceCode: number; count: number }[]>`
        SELECT s."subjectId", t."provinceCode", count(DISTINCT t."userId")::int AS count
        FROM tutor_profiles t JOIN users u ON u.id = t."userId" JOIN tutor_subjects s ON s."tutorId" = t."userId"
        WHERE ${visible} AND t."provinceCode" IS NOT NULL GROUP BY 1, 2`,
      this.prisma.$queryRaw<{ subjectId: string; count: number }[]>`
        SELECT s."subjectId", count(DISTINCT t."userId")::int AS count
        FROM tutor_profiles t JOIN users u ON u.id = t."userId" JOIN tutor_subjects s ON s."tutorId" = t."userId"
        WHERE ${visible} GROUP BY 1`,
    ]);
    return { tutors, coverage, subjects: online };
  }

  /** Dữ liệu thẻ gia sư (giữ đúng thứ tự ids). */
  async cards(ids: string[]) {
    if (!ids.length) return [];
    const [profiles, names] = await Promise.all([
      this.prisma.tutorProfile.findMany({
        where: { userId: { in: ids } },
        include: { user: { select: { fullName: true, avatarFileId: true } }, subjects: true },
      }),
      this.catalog.lookup(),
    ]);
    const byId = new Map(profiles.map((p) => [p.userId, p]));
    return ids.map((id) => byId.get(id)!).filter(Boolean).map((p) => ({
      id: p.userId,
      slug: p.slug,
      fullName: p.user.fullName,
      avatarUrl: this.files.publicUrl(p.user.avatarFileId),
      headline: p.headline,
      tutorType: p.tutorType,
      educationSummary: p.educationSummary,
      yearsExperience: p.yearsExperience,
      hourlyRate: p.hourlyRate,
      ratingAvg: p.ratingAvg,
      ratingCount: p.ratingCount,
      completedSessions: p.completedSessions,
      verifiedBadges: p.verifiedBadges,
      teachesOnline: p.teachesOnline,
      teachesOffline: p.teachesOffline,
      provinceName: p.provinceCode ? names.provinces.get(p.provinceCode) ?? null : null,
      subjects: [...new Set(p.subjects.map((s) => names.subjects.get(s.subjectId)).filter(Boolean))] as string[],
    }));
  }

  async profile(slug: string, viewerId?: string) {
    const p = await this.prisma.tutorProfile.findUnique({
      where: { slug },
      include: {
        user: { select: { fullName: true, avatarFileId: true, status: true, createdAt: true } },
        subjects: true,
        goalTags: true,
        availability: { orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
        areas: true,
        credentials: { where: { status: 'VERIFIED' }, orderBy: { createdAt: 'asc' } },
      },
    });
    // Chủ hồ sơ được xem trước hồ sơ của mình khi chưa duyệt
    const isOwner = viewerId && p?.userId === viewerId;
    if (!p || p.user.status !== 'ACTIVE' || (p.status !== 'APPROVED' && !isOwner)) throw notFound('Gia sư');
    const names = await this.catalog.lookup();
    const wards = p.areas.length
      ? await this.prisma.ward.findMany({ where: { code: { in: p.areas.map((a) => a.wardCode) } }, select: { code: true, name: true } })
      : [];
    const reviews = await this.prisma.review.findMany({
      where: { tutorId: p.userId, status: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { author: { select: { fullName: true } }, engagement: { select: { subjectId: true, gradeLevelId: true } } },
    });
    const subjectMap = new Map<string, string[]>();
    for (const s of p.subjects) subjectMap.set(s.subjectId, [...(subjectMap.get(s.subjectId) ?? []), s.gradeLevelId]);
    const gradeOrder = [...names.grades.keys()];
    const [card] = await this.cards([p.userId]);
    // Chỉ tính lớp kết nối qua Learnly (lớp tự mời không kiểm chứng được) và mỗi gia đình một lần
    const paidFamilies = await this.prisma.tuitionInvoice.findMany({
      where: { tutorId: p.userId, status: 'PAID', engagement: { origin: 'MARKETPLACE' } }, distinct: ['payerUserId'], select: { payerUserId: true },
    });
    const payeeVerified = !!p.bankAccountName && p.verifiedBadges.includes('IDENTITY') && bankNameMatches(p.bankAccountName, p.user.fullName);
    return {
      ...card,
      paidFamilies: paidFamilies.length,
      payeeVerified,
      status: p.status,
      bio: p.bio,
      gender: p.gender,
      memberSince: p.user.createdAt,
      responseRate: p.applicationsTotal >= 3 ? p.applicationsAnswered / p.applicationsTotal : null,
      subjectsDetail: [...subjectMap.entries()].map(([subjectId, grades]) => ({
        subjectId,
        subjectName: names.subjects.get(subjectId),
        grades: grades.sort((a, b) => gradeOrder.indexOf(a) - gradeOrder.indexOf(b)).map((g) => ({ id: g, name: names.grades.get(g) })),
      })),
      goals: p.goalTags.map((g) => ({ id: g.goalTagId, name: names.goals.get(g.goalTagId) })),
      availability: p.availability.map(({ dayOfWeek, startMinute, endMinute }) => ({ dayOfWeek, startMinute, endMinute })),
      areas: wards.map((w) => w.name).sort(),
      credentials: p.credentials.filter((c) => c.type !== 'IDENTITY').map((c) => ({
        type: c.type, title: c.title, issuer: c.issuer, issuedYear: c.issuedYear, score: c.score,
      })),
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        criteria: r.criteria,
        comment: r.comment,
        tutorReply: r.tutorReply,
        createdAt: r.createdAt,
        authorName: shortName(r.author.fullName),
        subjectName: names.subjects.get(r.engagement.subjectId),
        gradeName: names.grades.get(r.engagement.gradeLevelId),
      })),
    };
  }

  /**
   * Các thời điểm bắt đầu còn trống (bước 30 phút) trong lịch rảnh của gia sư,
   * không trùng buổi học đã có, cách hiện tại ≥ 12 giờ.
   */
  async freeSlots(tutorId: string, durationMinutes: number, days = 14) {
    const tutor = await this.prisma.tutorProfile.findUnique({ where: { userId: tutorId }, include: { availability: true } });
    if (!tutor || tutor.status !== 'APPROVED') throw notFound('Gia sư');
    const now = new Date();
    const horizonEnd = new Date(now.getTime() + (days + 1) * 86400_000);
    const busy = await this.prisma.lessonSession.findMany({
      where: { tutorId, status: { in: ['SCHEDULED', 'COMPLETED'] }, endsAt: { gt: now }, startsAt: { lt: horizonEnd } },
      select: { startsAt: true, endsAt: true },
    });
    const earliest = now.getTime() + MIN_BOOKING_LEAD_HOURS * 3600_000;
    const today = vnDateIso(now);
    const result: { date: string; startsAt: string; startMinute: number }[] = [];
    for (let d = 0; d <= days; d++) {
      const date = addDaysIso(today, d);
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      for (const slot of tutor.availability.filter((a) => a.dayOfWeek === dow)) {
        for (let m = slot.startMinute; m + durationMinutes <= slot.endMinute; m += 30) {
          const start = fromVnLocal(date, m);
          const end = new Date(start.getTime() + durationMinutes * 60_000);
          if (start.getTime() < earliest) continue;
          if (busy.some((b) => b.startsAt < end && b.endsAt > start)) continue;
          result.push({ date, startsAt: start.toISOString(), startMinute: m });
        }
      }
    }
    return result;
  }
}
