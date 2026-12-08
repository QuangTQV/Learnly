/**
 * Dữ liệu lớn, sát thực tế, để thử và ĐO độ chính xác của thuật toán đề xuất. CHỈ dùng cho dev.
 *
 *   pnpm --filter @learnly/api db:seed:bulk               # 600 gia sư, 400 nhu cầu (mặc định)
 *   TUTORS=2000 REQUESTS=1000 pnpm --filter @learnly/api db:seed:bulk
 *   pnpm --filter @learnly/api db:seed:bulk -- --clean    # xóa toàn bộ dữ liệu sinh ra (SĐT 0399…)
 *
 * Cách mô phỏng:
 *  - Mỗi gia sư có "chất lượng dạy thật" q (ẩn). Thuật toán chỉ thấy những gì sàn thật thấy: đánh giá (nhiễu theo q),
 *    số buổi, kinh nghiệm, lịch, giá, khu vực.
 *  - Mỗi phụ huynh có độ hài lòng thật với từng gia sư (lịch, giá, q, khoảng cách, mục tiêu) — không lộ cho thuật toán.
 *  - Nhu cầu được xử lý theo thứ tự thời gian bằng chính MatchingService: gia sư nhận lớp sẽ kín lịch dần,
 *    lời mời dồn lại — đúng như ngoài đời. Phụ huynh xem danh sách (người ở trên được xem nhiều hơn), mời, học thử,
 *    học tiếp hay không theo độ hài lòng thật.
 *  - Cuối cùng in độ chính xác: NDCG@8, tỉ lệ có "gia sư tốt nhất thật" trong top 8, so với xếp ngẫu nhiên và xếp theo
 *    số sao. Trang admin "Thuật toán" có đủ số liệu học thử để đọc.
 */
import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import { countFittingSessions, normalizeVi, subtractBusy, WeeklySlot } from '@learnly/shared';
import * as argon2 from 'argon2';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../src/common/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.module';
import { MatchingService } from '../src/modules/matching/matching.service';

const PHONE_PREFIX = '+84399';
const TUTORS = Number(process.env.TUTORS ?? 600);
const REQUESTS = Number(process.env.REQUESTS ?? 400);
const DAYS = 90;

// ---------- Ngẫu nhiên có hạt giống: chạy lại ra cùng bộ dữ liệu ----------
let seed = Number(process.env.SEED ?? 20261208);
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const chance = (p: number) => rand() < p;
const normal = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand());
const weighted = <T>(pairs: [T, number][]) => { let r = rand() * pairs.reduce((s, [, w]) => s + w, 0); for (const [v, w] of pairs) if ((r -= w) <= 0) return v; return pairs[0][0]; };
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const round10k = (x: number) => Math.round(x / 10_000) * 10_000;

// ---------- Danh mục ----------
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý'];
const DEM_NU = ['Thị', 'Ngọc', 'Thu', 'Thanh', 'Minh', 'Phương', 'Hải', 'Bảo', 'Khánh'];
const DEM_NAM = ['Văn', 'Minh', 'Đức', 'Quang', 'Hữu', 'Thanh', 'Gia', 'Hoàng', 'Tuấn'];
const TEN_NU = ['Lan', 'Hương', 'Linh', 'Trang', 'Hà', 'Mai', 'Ngọc', 'Thảo', 'Vy', 'Anh', 'Hằng', 'Yến', 'Nhung', 'Quỳnh', 'Hạnh', 'Giang'];
const TEN_NAM = ['Nam', 'Hùng', 'Dũng', 'Long', 'Huy', 'Khoa', 'Tuấn', 'Phúc', 'Minh', 'Quân', 'Sơn', 'Trung', 'Đạt', 'Bình', 'Kiên', 'Toàn'];
const fullName = (female: boolean) => `${pick(HO)} ${pick(female ? DEM_NU : DEM_NAM)} ${pick(female ? TEN_NU : TEN_NAM)}`;

const PROVINCES: [number, number][] = [[1, 45], [79, 35], [48, 8], [31, 6], [92, 6]]; // Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ
const SUBJECTS: [string, number][] = [['toan', 30], ['tieng_anh', 25], ['ngu_van', 10], ['vat_ly', 8], ['hoa_hoc', 8], ['tieng_viet', 5], ['sinh_hoc', 4], ['tin_hoc', 4], ['khtn', 3], ['tieng_nhat', 2], ['tieng_trung', 1]];
const SUBJECT_NAMES: Record<string, string> = {
  toan: 'Toán', tieng_anh: 'Tiếng Anh', ngu_van: 'Ngữ văn', vat_ly: 'Vật lý', hoa_hoc: 'Hóa học', tieng_viet: 'Tiếng Việt', sinh_hoc: 'Sinh học',
  tin_hoc: 'Tin học', khtn: 'Khoa học tự nhiên', tieng_nhat: 'Tiếng Nhật', tieng_trung: 'Tiếng Trung',
};
const GRADE_BANDS: Record<string, string[][]> = {
  tieu_hoc: [['lop_1', 'lop_2', 'lop_3'], ['lop_3', 'lop_4', 'lop_5'], ['lop_1', 'lop_2', 'lop_3', 'lop_4', 'lop_5']],
  thcs: [['lop_6', 'lop_7'], ['lop_8', 'lop_9'], ['lop_6', 'lop_7', 'lop_8', 'lop_9']],
  thpt: [['lop_10', 'lop_11'], ['lop_11', 'lop_12'], ['lop_10', 'lop_11', 'lop_12']],
};
const SUBJECT_STAGES: Record<string, string[]> = {
  tieng_viet: ['tieu_hoc'], khtn: ['thcs'], vat_ly: ['thpt', 'thcs'], hoa_hoc: ['thpt', 'thcs'], sinh_hoc: ['thpt'],
  tin_hoc: ['thcs', 'thpt'], tieng_nhat: ['thpt'], tieng_trung: ['thpt'],
};
const GOALS_BY_STAGE: Record<string, string[]> = {
  tieu_hoc: ['mat_goc', 'theo_kip_lop', 'nang_cao', 'on_thi_vao_6'],
  thcs: ['mat_goc', 'theo_kip_lop', 'nang_cao', 'hsg', 'on_thi_vao_10'],
  thpt: ['mat_goc', 'theo_kip_lop', 'nang_cao', 'hsg', 'on_thi_tot_nghiep', 'on_thi_dgnl'],
};
const stageOf = (grade: string) => (['lop_1', 'lop_2', 'lop_3', 'lop_4', 'lop_5'].includes(grade) ? 'tieu_hoc' : ['lop_6', 'lop_7', 'lop_8', 'lop_9'].includes(grade) ? 'thcs' : 'thpt');
const GRADE_NAMES = (g: string) => `Lớp ${g.replace('lop_', '')}`;

const wardsByProvince = new Map<number, number[]>();
for (const w of JSON.parse(readFileSync(join(__dirname, 'data', 'wards.json'), 'utf8')) as { code: number; province_code: number }[]) {
  wardsByProvince.set(w.province_code, [...(wardsByProvince.get(w.province_code) ?? []), w.code]);
}
/** Phường: ưu tiên khu trung tâm (đầu danh sách) để cung và cầu gặp nhau như ngoài đời. */
const pickWardIndex = (n: number) => Math.min(n - 1, Math.floor(Math.abs(normal()) * Math.min(25, n / 3)));

// ---------- Kiểu dữ liệu mô phỏng ----------
interface SimTutor {
  id: string; q: number; provinceCode: number; wards: Set<number>; subjects: { subjectId: string; grades: string[] }[]; goals: string[];
  hourlyRate: number; teachesOnline: boolean; teachesOffline: boolean; availability: WeeklySlot[]; busy: { dayOfWeek: number; startMinute: number; endMinute: number }[];
  gender: 'MALE' | 'FEMALE'; acceptProb: number; ratingAvg: number;
}

function availabilityFor(type: string): WeeklySlot[] {
  const slots: WeeklySlot[] = [];
  const weekdays = type === 'UNIVERSITY_STUDENT' ? int(3, 6) : int(2, 5);
  const days = [1, 2, 3, 4, 5].sort(() => rand() - 0.5).slice(0, Math.min(5, weekdays));
  for (const d of days) {
    const start = pick([17 * 60, 17 * 60 + 30, 18 * 60, 18 * 60 + 30, 19 * 60]);
    slots.push({ dayOfWeek: d, startMinute: start, endMinute: Math.min(22 * 60, start + pick([120, 150, 180, 210, 240])) });
  }
  for (const d of [6, 0]) {
    if (chance(0.6)) slots.push({ dayOfWeek: d, startMinute: pick([7 * 60 + 30, 8 * 60, 9 * 60]), endMinute: pick([11 * 60, 11 * 60 + 30]) });
    if (chance(0.4)) slots.push({ dayOfWeek: d, startMinute: pick([14 * 60, 15 * 60]), endMinute: pick([17 * 60, 18 * 60]) });
  }
  return slots;
}

async function clean(prisma: PrismaService) {
  const users = await prisma.user.findMany({ where: { phone: { startsWith: PHONE_PREFIX } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  if (!ids.length) { console.log('Không có dữ liệu bulk để xóa.'); return; }
  await prisma.$transaction(async (tx) => {
    const engagementWhere = { OR: [{ tutorId: { in: ids } }, { payerUserId: { in: ids } }] };
    await tx.engagementSchedule.deleteMany({ where: { engagement: engagementWhere } });
    await tx.engagement.deleteMany({ where: engagementWhere });
    await tx.requestApplication.deleteMany({ where: { OR: [{ tutorId: { in: ids } }, { request: { createdById: { in: ids } } }] } });
    await tx.matchSuggestion.deleteMany({ where: { OR: [{ tutorId: { in: ids } }, { request: { createdById: { in: ids } } }] } });
    await tx.learningRequest.deleteMany({ where: { createdById: { in: ids } } });
    await tx.studentProfile.deleteMany({ where: { consentByUserId: { in: ids } } });
    await tx.user.deleteMany({ where: { id: { in: ids } } });
  }, { timeout: 120_000 });
  console.log(`Đã xóa ${ids.length} tài khoản bulk và dữ liệu liên quan.`);
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy dữ liệu bulk trên production.');
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    if (process.argv.includes('--clean')) return await clean(prisma);
    if (await prisma.user.count({ where: { phone: { startsWith: PHONE_PREFIX } } })) {
      console.log('Đã có dữ liệu bulk. Xóa trước bằng: pnpm --filter @learnly/api db:seed:bulk -- --clean');
      return;
    }
    const matching = new MatchingService(prisma, new CatalogService(prisma));
    const passwordHash = await argon2.hash('Demo@1234');
    const now = Date.now();
    let phoneSeq = 0;
    const nextPhone = () => `${PHONE_PREFIX}${String(++phoneSeq).padStart(6, '0')}`;

    // ===================== Gia sư =====================
    console.log(`• Tạo ${TUTORS} gia sư…`);
    const tutors = new Map<string, SimTutor>();
    for (let i = 0; i < TUTORS; i++) {
      const female = chance(0.65);
      const name = fullName(female);
      const type = weighted<'UNIVERSITY_STUDENT' | 'TEACHER' | 'PROFESSIONAL'>([['UNIVERSITY_STUDENT', 55], ['TEACHER', 30], ['PROFESSIONAL', 15]]);
      const q = clamp((rand() + rand() + rand()) / 3 + (type === 'TEACHER' ? 0.08 : 0));
      const provinceCode = weighted(PROVINCES);
      const wards = wardsByProvince.get(provinceCode)!;
      const center = pickWardIndex(wards.length);
      const served = new Set(Array.from({ length: int(2, 8) }, () => wards[clamp(center + int(-4, 4), 0, wards.length - 1)]));
      const main = weighted(SUBJECTS);
      const subjectIds = [main, ...(chance(0.3) ? [weighted(SUBJECTS)] : [])].filter((v, k, a) => a.indexOf(v) === k);
      const subjects = subjectIds.map((subjectId) => {
        const stages = SUBJECT_STAGES[subjectId] ?? ['tieu_hoc', 'thcs', 'thpt'];
        return { subjectId, grades: pick(GRADE_BANDS[pick(stages)]) };
      });
      const goals = [...new Set(subjects.flatMap((s) => GOALS_BY_STAGE[stageOf(s.grades[0])].filter(() => chance(0.45))))].slice(0, 4);
      const years = type === 'UNIVERSITY_STUDENT' ? int(0, 4) : type === 'TEACHER' ? int(2, 20) : int(1, 12);
      const baseRate = type === 'UNIVERSITY_STUDENT' ? 140_000 : type === 'TEACHER' ? 260_000 : 300_000;
      const hourlyRate = clamp(round10k(baseRate * (0.8 + 0.5 * q + 0.25 * normal())), 80_000, 600_000);
      const isNew = chance(0.3);
      const ratingCount = isNew ? 0 : Math.round(Math.exp(rand() * 4)); // 1..55, đuôi dài
      const ratingAvg = ratingCount ? Math.round(clamp(3.6 + 1.4 * q + 0.35 * normal() / Math.sqrt(ratingCount), 3, 5) * 10) / 10 : 0;
      const applicationsTotal = isNew ? int(0, 2) : int(3, 40);
      const acceptProb = clamp(0.45 + 0.5 * rand());
      const teachesOffline = chance(0.75);
      const availability = availabilityFor(type);
      const headline = `${type === 'TEACHER' ? 'Giáo viên' : 'Gia sư'} ${subjects.map((s) => SUBJECT_NAMES[s.subjectId]).join(', ')} ${subjects[0].grades.map(GRADE_NAMES).join(', ')}`;
      const user = await prisma.user.create({
        data: {
          phone: nextPhone(), fullName: name, passwordHash, phoneVerifiedAt: new Date(), termsAcceptedAt: new Date(), roles: { create: { role: 'TUTOR' } },
          tutorProfile: {
            create: {
              slug: `${normalizeVi(name).replace(/ /g, '-')}-b${i}`, headline, bio: `${headline}. Dạy dễ hiểu, kiên nhẫn, bám sát chương trình.`,
              tutorType: type, educationSummary: type === 'UNIVERSITY_STUDENT' ? 'Sinh viên' : type === 'TEACHER' ? 'Giáo viên THCS/THPT' : 'Kỹ sư / chuyên gia',
              yearsExperience: years, teachesOnline: !teachesOffline || chance(0.7), teachesOffline, hourlyRate, provinceCode,
              gender: female ? 'FEMALE' : 'MALE', status: 'APPROVED', approvedAt: new Date(now - int(5, 400) * 86400_000),
              verifiedBadges: ['IDENTITY', ...(chance(0.75) ? [type === 'UNIVERSITY_STUDENT' ? 'STUDENT_CARD' : 'DEGREE'] : [])],
              ratingAvg, ratingCount, completedSessions: ratingCount * int(3, 10) + (isNew ? int(0, 4) : 0),
              lateCancelCount: Math.max(0, Math.round((1 - q) * 4 * rand() - 1)),
              applicationsTotal, applicationsAnswered: Math.round(applicationsTotal * acceptProb),
              searchText: normalizeVi([name, headline, ...subjects.map((s) => SUBJECT_NAMES[s.subjectId]), ...subjects.flatMap((s) => s.grades.map(GRADE_NAMES))].join(' ')),
              subjects: { create: subjects.flatMap((s) => s.grades.map((gradeLevelId) => ({ subjectId: s.subjectId, gradeLevelId }))) },
              goalTags: { create: goals.map((goalTagId) => ({ goalTagId })) },
              availability: { create: availability },
              areas: teachesOffline ? { create: [...served].map((wardCode) => ({ wardCode })) } : undefined,
            },
          },
        },
      });
      const p = await prisma.tutorProfile.findUniqueOrThrow({ where: { userId: user.id }, select: { teachesOnline: true } });
      tutors.set(user.id, {
        id: user.id, q, provinceCode, wards: teachesOffline ? served : new Set(), subjects, goals, hourlyRate, teachesOnline: p.teachesOnline,
        teachesOffline, availability, busy: [], gender: female ? 'FEMALE' : 'MALE', acceptProb, ratingAvg,
      });
      if ((i + 1) % 100 === 0) process.stdout.write(`  ${i + 1}/${TUTORS}\n`);
    }

    // ===================== Nhu cầu + hành vi phụ huynh =====================
    console.log(`• Mô phỏng ${REQUESTS} phụ huynh đăng nhu cầu trong ${DAYS} ngày qua (dùng MatchingService thật)…`);
    const evalRows: { algo: number; random: number; byStars: number; firstInTop3: { algo: boolean; random: boolean; byStars: boolean }; bestInTop: boolean; eligible: number }[] = [];
    const outcome = { noCandidate: 0, invited: 0, trials: 0, continued: 0, stopped: 0, pendingTrials: 0, noTutorAccepted: 0 };
    const pendingByTutor = new Map<string, number>();

    for (let i = 0; i < REQUESTS; i++) {
      const createdAt = new Date(now - (DAYS - (i * DAYS) / REQUESTS) * 86400_000);
      const ageDays = (now - createdAt.getTime()) / 86400_000;
      const female = chance(0.6);
      const parentName = fullName(female);
      const subjectId = weighted(SUBJECTS);
      const stage = pick(SUBJECT_STAGES[subjectId] ?? ['tieu_hoc', 'thcs', 'thpt']);
      const gradeLevelId = pick(pick(GRADE_BANDS[stage]));
      const provinceCode = weighted(PROVINCES);
      const wards = wardsByProvince.get(provinceCode)!;
      const mode = weighted<'ONLINE' | 'OFFLINE' | 'EITHER'>([['OFFLINE', 45], ['EITHER', 30], ['ONLINE', 25]]);
      const wardCode = mode === 'ONLINE' ? null : wards[pickWardIndex(wards.length)];
      const budgetMax = round10k({ tieu_hoc: 180_000, thcs: 230_000, thpt: 280_000 }[stage]! * (0.75 + 0.6 * rand()));
      const sessionsPerWeek = weighted([[1, 15], [2, 60], [3, 25]]);
      const sessionMinutes = weighted([[90, 65], [60, 15], [120, 20]]);
      const preferredSlots: WeeklySlot[] = [];
      for (const d of [1, 2, 3, 4, 5].sort(() => rand() - 0.5).slice(0, int(2, 4))) {
        const s = pick([17 * 60 + 30, 18 * 60, 19 * 60]);
        preferredSlots.push({ dayOfWeek: d, startMinute: s, endMinute: Math.min(22 * 60, s + int(150, 210)) });
      }
      if (chance(0.5)) preferredSlots.push({ dayOfWeek: pick([6, 0]), startMinute: 8 * 60, endMinute: 11 * 60 + 30 });
      const goal = pick(GOALS_BY_STAGE[stage]);
      const genderPref = chance(0.1) ? pick(['MALE', 'FEMALE'] as const) : null;

      const parent = await prisma.user.create({
        data: { phone: nextPhone(), fullName: parentName, passwordHash, phoneVerifiedAt: new Date(), termsAcceptedAt: new Date(), roles: { create: { role: 'PARENT' } }, createdAt },
      });
      const student = await prisma.studentProfile.create({
        data: {
          fullName: `${parentName.split(' ')[0]} ${fullName(chance(0.5)).split(' ').slice(1).join(' ')}`, gradeLevelId, consentByUserId: parent.id, consentAt: createdAt,
          guardians: { create: { guardianUserId: parent.id, relationship: 'PARENT' } },
        },
      });
      const request = await prisma.learningRequest.create({
        data: {
          createdById: parent.id, studentId: student.id, subjectId, gradeLevelId, goalTagIds: [goal], provinceCode, wardCode, mode,
          description: `Con học ${GRADE_NAMES(gradeLevelId)}, cần học ${SUBJECT_NAMES[subjectId]} ${pick(['để theo kịp trên lớp', 'để ôn thi', 'vì đang mất gốc', 'để nâng cao'])}.`,
          budgetMin: Math.max(50_000, budgetMax - 80_000), budgetMax, sessionsPerWeek, sessionMinutes,
          preferredSlots: preferredSlots as unknown as Prisma.InputJsonValue, tutorGenderPref: genderPref,
          expiresAt: new Date(createdAt.getTime() + 14 * 86400_000), createdAt,
        },
      });

      // Thuật toán thật
      const ranked = await matching.computeForRequest(request.id);
      await prisma.matchSuggestion.updateMany({ where: { requestId: request.id }, data: { createdAt } });

      // Độ hài lòng THẬT của phụ huynh (ẩn với thuật toán) với mọi gia sư đủ điều kiện
      const truth = (t: SimTutor) => {
        const net = subtractBusy(t.availability, t.busy);
        const fits = countFittingSessions(net, preferredSlots, sessionMinutes);
        if (!fits) return null;
        if (!t.subjects.some((s) => s.subjectId === subjectId && s.grades.includes(gradeLevelId))) return null;
        if (t.hourlyRate > budgetMax * 1.2) return null;
        if (genderPref && t.gender !== genderPref) return null;
        const atWard = t.teachesOffline && wardCode != null && t.wards.has(wardCode);
        const sameProvince = t.teachesOffline && t.provinceCode === provinceCode;
        const prox = mode === 'ONLINE' ? (t.teachesOnline ? 1 : null)
          : mode === 'OFFLINE' ? (atWard ? 1 : sameProvince ? 0.3 : null)
            : Math.max(atWard ? 1 : 0, t.teachesOnline ? 0.7 : 0, sameProvince ? 0.3 : 0) || null;
        if (prox == null) return null;
        const sched = clamp(fits / sessionsPerWeek);
        const price = t.hourlyRate <= budgetMax ? 0.85 + 0.15 * clamp((budgetMax - t.hourlyRate) / budgetMax * 3) : clamp(1 - (t.hourlyRate - budgetMax) / (0.2 * budgetMax)) * 0.7;
        const goalFit = t.goals.includes(goal) ? 1 : 0.4;
        return 0.30 * sched + 0.15 * price + 0.35 * t.q + 0.12 * prox + 0.08 * goalFit;
      };
      const pool = [...tutors.values()].map((t) => ({ t, u: truth(t) })).filter((x): x is { t: SimTutor; u: number } => x.u != null);
      const utility = new Map(pool.map((x) => [x.t.id, x.u]));
      // Mức liên quan theo thứ hạng thật trong nhóm đủ điều kiện: top 10% → 3, top 25% → 2, top 50% → 1, còn lại 0
      const sortedTrue = [...pool].sort((a, b) => b.u - a.u);
      const rel = new Map(sortedTrue.map((x, k) => {
        const p = k / sortedTrue.length;
        return [x.t.id, p < 0.1 ? 3 : p < 0.25 ? 2 : p < 0.5 ? 1 : 0];
      }));
      const dcg = (ids: string[]) => ids.slice(0, 8).reduce((s, id, k) => s + (2 ** (rel.get(id) ?? 0) - 1) / Math.log2(k + 2), 0);
      const ideal = dcg(sortedTrue.map((x) => x.t.id));
      if (pool.length >= 5 && ideal > 0) {
        const top3 = new Set(sortedTrue.slice(0, 3).map((x) => x.t.id));
        const shuffled = [...pool].sort(() => rand() - 0.5).map((x) => x.t.id);
        const byStars = [...pool].sort((a, b) => b.t.ratingAvg - a.t.ratingAvg).map((x) => x.t.id);
        const algoIds = ranked.map((r) => r.tutorId).filter((id) => tutors.has(id));
        evalRows.push({
          algo: dcg(algoIds) / ideal, random: dcg(shuffled) / ideal, byStars: dcg(byStars) / ideal,
          firstInTop3: { algo: top3.has(algoIds[0]), random: top3.has(shuffled[0]), byStars: top3.has(byStars[0]) },
          bestInTop: algoIds.slice(0, 8).includes(sortedTrue[0].t.id), eligible: pool.length,
        });
      }

      // Hành vi: xem từ trên xuống (người ở trên được xem nhiều hơn), mời người thấy hợp
      const shown = ranked.filter((r) => tutors.has(r.tutorId));
      if (!shown.length) { outcome.noCandidate++; continue; }
      const viewed = shown.filter((_, k) => chance(1 / (1 + 0.35 * k)));
      const invitees = viewed
        .map((r) => ({ r, u: (utility.get(r.tutorId) ?? 0) + 0.04 * normal() }))
        .sort((a, b) => b.u - a.u)
        .filter((x, k) => k === 0 || x.u > 0.55)
        .slice(0, int(1, 3));
      outcome.invited += invitees.length;
      const accepted: { t: SimTutor; u: number; appId: string }[] = [];
      for (const { r } of invitees) {
        const t = tutors.get(r.tutorId)!;
        const pending = pendingByTutor.get(t.id) ?? 0;
        const responds = ageDays > 3 || chance(0.4); // nhu cầu mới đăng: nhiều lời mời còn chờ
        const accepts = responds && chance(t.acceptProb * (1 - 0.08 * pending));
        const app = await prisma.requestApplication.create({
          data: {
            requestId: request.id, tutorId: t.id, origin: 'PARENT_INVITED', inviteMessage: 'Cô/thầy nhận lớp được không ạ?',
            // Gia sư nhận lời = PENDING + tutorConfirmedAt (chờ phụ huynh chọn); chưa trả lời = PENDING không có tutorConfirmedAt
            status: !responds || accepts ? 'PENDING' : 'DECLINED',
            tutorConfirmedAt: accepts ? new Date(createdAt.getTime() + 6 * 3600_000) : null,
            respondedAt: responds ? new Date(createdAt.getTime() + 6 * 3600_000) : null, createdAt,
          },
        });
        await prisma.matchSuggestion.updateMany({ where: { requestId: request.id, tutorId: t.id }, data: { invitedAt: createdAt } });
        if (!responds) pendingByTutor.set(t.id, pending + 1);
        if (accepts) accepted.push({ t, u: utility.get(t.id) ?? 0, appId: app.id });
      }
      if (!accepted.length) { outcome.noTutorAccepted++; if (ageDays > 14) await prisma.learningRequest.update({ where: { id: request.id }, data: { status: 'EXPIRED' } }); continue; }

      // Học thử với người thấy hợp nhất; quyết định theo chất lượng thật + độ khớp lịch
      const chosen = accepted.sort((a, b) => b.u - a.u)[0];
      await prisma.requestApplication.update({ where: { id: chosen.appId }, data: { status: 'ACCEPTED' } });
      outcome.trials++;
      const decided = ageDays > 5;
      // Học tiếp chủ yếu do chất lượng dạy thật, phần còn lại do mức hợp tổng thể (lịch, giá, khoảng cách)
      const continues = decided && chance(1 / (1 + Math.exp(-10 * (0.6 * chosen.t.q + 0.4 * chosen.u - 0.55))));
      const status = !decided ? 'TRIAL_SCHEDULED' : continues ? 'ACTIVE' : 'CANCELLED';
      const engagement = await prisma.engagement.create({
        data: {
          origin: 'MARKETPLACE', requestId: request.id, applicationId: chosen.appId, tutorId: chosen.t.id, studentId: student.id, payerUserId: parent.id,
          subjectId, gradeLevelId, mode: mode === 'EITHER' ? (chosen.t.wards.has(wardCode ?? -1) ? 'OFFLINE' : 'ONLINE') : mode,
          hourlyRate: chosen.t.hourlyRate, sessionMinutes, status, createdAt, contactRevealedAt: createdAt,
          startedAt: continues ? new Date(createdAt.getTime() + 5 * 86400_000) : null,
        },
      });
      if (!decided) { outcome.pendingTrials++; continue; }
      if (!continues) { outcome.stopped++; await prisma.learningRequest.update({ where: { id: request.id }, data: { status: 'CLOSED' } }); continue; }
      outcome.continued++;
      await prisma.learningRequest.update({ where: { id: request.id }, data: { status: 'MATCHED' } });
      // Lớp cố định chiếm lịch gia sư → các nhu cầu sau thấy gia sư này bận hơn
      const net = subtractBusy(chosen.t.availability, chosen.t.busy);
      const days = new Set<number>();
      for (const slot of net) {
        if (days.size >= sessionsPerWeek || days.has(slot.dayOfWeek)) continue;
        const want = preferredSlots.find((p) => p.dayOfWeek === slot.dayOfWeek && Math.min(p.endMinute, slot.endMinute) - Math.max(p.startMinute, slot.startMinute) >= sessionMinutes);
        if (!want) continue;
        const start = Math.max(want.startMinute, slot.startMinute);
        days.add(slot.dayOfWeek);
        chosen.t.busy.push({ dayOfWeek: slot.dayOfWeek, startMinute: start, endMinute: start + sessionMinutes });
        await prisma.engagementSchedule.create({
          data: { engagementId: engagement.id, dayOfWeek: slot.dayOfWeek, startMinute: start, durationMinutes: sessionMinutes, effectiveFrom: new Date(createdAt.getTime() + 5 * 86400_000) },
        });
      }
      await prisma.tutorProfile.update({ where: { userId: chosen.t.id }, data: { activeEngagements: { increment: 1 } } });
      if ((i + 1) % 50 === 0) process.stdout.write(`  ${i + 1}/${REQUESTS}\n`);
    }

    // ===================== Kết quả =====================
    const avg = (f: (r: (typeof evalRows)[number]) => number) => evalRows.reduce((s, r) => s + f(r), 0) / Math.max(1, evalRows.length);
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    console.log(`
Đã tạo ${TUTORS} gia sư, ${REQUESTS} phụ huynh/nhu cầu (SĐT bắt đầu 0399…, mật khẩu Demo@1234).

Hành vi mô phỏng: ${outcome.invited} lời mời · ${outcome.trials} buổi học thử (${outcome.pendingTrials} chưa có kết quả)
  · ${outcome.continued} học tiếp · ${outcome.stopped} dừng sau thử · ${outcome.noTutorAccepted} nhu cầu chưa có gia sư nhận
  · ${outcome.noCandidate} nhu cầu không có gia sư phù hợp

ĐỘ CHÍNH XÁC XẾP HẠNG (trên ${evalRows.length} nhu cầu có ≥ 5 gia sư đủ điều kiện, trung bình ${Math.round(avg((r) => r.eligible))} người/nhu cầu)
                                 Learnly   Theo số sao   Ngẫu nhiên
  NDCG@8 (1.0 = hoàn hảo)        ${avg((r) => r.algo).toFixed(3)}     ${avg((r) => r.byStars).toFixed(3)}         ${avg((r) => r.random).toFixed(3)}
  Người xếp số 1 thuộc top 3 thật ${pct(avg((r) => +r.firstInTop3.algo)).padStart(6)}    ${pct(avg((r) => +r.firstInTop3.byStars)).padStart(6)}        ${pct(avg((r) => +r.firstInTop3.random)).padStart(6)}
  Người hợp nhất thật có trong top 8 của Learnly: ${pct(avg((r) => (r.bestInTop ? 1 : 0)))}

Xem phễu và tiêu chí tại trang admin /admin/thuat-toan. Thử đăng nhập một gia sư/phụ huynh bất kỳ, ví dụ ${PHONE_PREFIX.replace('+84', '0')}000001.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => { console.error('\n✗', e); process.exitCode = 1; });
