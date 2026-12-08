import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AiFeature, Engagement, Prisma } from '@prisma/client';
import {
  AI_DIFFICULTY_LABELS, AI_FORMAT_LABELS, LABELS, aiLessonPlanSchema, aiWorksheetSchema, detectContactInfo, formatVnd, redactContacts, toVnParts,
} from '@learnly/shared';
import type * as z3 from 'zod';
import type * as z from 'zod/v4';
import { AuthUser, requirePhoneVerified } from '../../common/auth';
import { config } from '../../common/config';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { NotificationsService } from '../notifications/notifications.service';
import { extractCv } from './cv-text';
import { Effort, LLM_PROVIDER, LlmProvider, LlmRequest } from './llm';
import * as P from './prompts';

const unavailable = (message: string) => new HttpException({ message }, HttpStatus.SERVICE_UNAVAILABLE);
const tooMany = (message: string) => new HttpException({ message }, HttpStatus.TOO_MANY_REQUESTS);

/** Gọi học sinh bằng tên (chữ cuối trong họ tên) — không gửi họ tên đầy đủ ra ngoài. */
const givenName = (fullName: string) => fullName.trim().split(/\s+/).pop() ?? fullName;
const vnDate = (d: Date) => { const p = toVnParts(d); return `${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year}`; };

interface RunSpec<T> {
  feature: AiFeature;
  engagementId?: string | null;
  title: string;
  input: Prisma.InputJsonValue;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  effort: Effort;
  images?: LlmRequest<T>['images'];
}

@Injectable()
export class AiService {
  private readonly logger = new Logger('AI');

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly notifications: NotificationsService,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
  ) {}

  // ---------- Hạ tầng: hạn mức, ngân sách, ghi nhận ----------

  private dailyLimit(user: AuthUser) {
    return user.roles.includes('TUTOR') ? config.aiDailyLimitTutor : config.aiDailyLimitOther;
  }

  private vnDayStart() {
    const p = toVnParts(new Date());
    return new Date(Date.UTC(p.year, p.month - 1, p.day) - 7 * 3600_000);
  }

  private async usedToday(userId: string) {
    return this.prisma.aiGeneration.count({ where: { userId, createdAt: { gte: this.vnDayStart() }, status: { not: 'FAILED' } } });
  }

  async status(user: AuthUser) {
    const limit = this.dailyLimit(user);
    const used = await this.usedToday(user.id);
    return { enabled: this.llm.enabled, used, limit, remaining: Math.max(0, limit - used) };
  }

  private async monthCostMicroUsd() {
    const now = new Date();
    const r = await this.prisma.aiGeneration.aggregate({ _sum: { costMicroUsd: true }, where: { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) } } });
    return r._sum.costMicroUsd ?? 0;
  }

  private async run<T>(user: AuthUser, spec: RunSpec<T>): Promise<{ id: string; output: T; createdAt: Date }> {
    if (!this.llm.enabled) throw unavailable('Tính năng AI chưa được bật trên hệ thống.');
    requirePhoneVerified(user);
    if ((await this.usedToday(user.id)) >= this.dailyLimit(user)) {
      throw tooMany(`Bạn đã dùng hết ${this.dailyLimit(user)} lượt AI hôm nay. Hạn mức được làm mới lúc 0 giờ.`);
    }
    if ((await this.monthCostMicroUsd()) >= config.aiMonthlyBudgetUsd * 1_000_000) {
      this.logger.error(`Đã chạm trần ngân sách AI tháng (${config.aiMonthlyBudgetUsd} USD) — tạm dừng AI`);
      throw unavailable('Tính năng AI đang tạm dừng. Vui lòng thử lại sau.');
    }

    const started = Date.now();
    const base = { userId: user.id, feature: spec.feature, engagementId: spec.engagementId ?? null, title: spec.title.slice(0, 200), input: spec.input };
    let result;
    try {
      result = await this.llm.generate({ system: spec.system, user: spec.prompt, schema: spec.schema, effort: spec.effort, images: spec.images });
    } catch (e) {
      this.logger.error(`Gọi AI thất bại (${spec.feature}): ${(e as Error).message}`);
      await this.prisma.aiGeneration.create({ data: { ...base, status: 'FAILED', model: this.llm.model, latencyMs: Date.now() - started, error: (e as Error).message.slice(0, 1000) } });
      throw unavailable('AI đang bận hoặc gặp sự cố. Vui lòng thử lại sau ít phút.');
    }
    const meta = {
      model: result.model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cacheReadTokens: result.usage.cacheReadTokens,
      cacheWriteTokens: result.usage.cacheWriteTokens,
      costMicroUsd: this.llm.costMicroUsd(result.model, result.usage),
      latencyMs: Date.now() - started,
    };
    if (!result.ok) {
      await this.prisma.aiGeneration.create({ data: { ...base, ...meta, status: result.reason === 'refused' ? 'REFUSED' : 'FAILED', error: result.reason } });
      if (result.reason === 'refused') throw badRequest('AI không thể xử lý nội dung này. Vui lòng diễn đạt lại yêu cầu.');
      throw unavailable('AI chưa tạo được kết quả hoàn chỉnh. Vui lòng thử lại hoặc thu hẹp yêu cầu.');
    }
    const row = await this.prisma.aiGeneration.create({ data: { ...base, ...meta, status: 'SUCCEEDED', output: result.output as Prisma.InputJsonValue } });
    return { id: row.id, output: result.output, createdAt: row.createdAt };
  }

  // ---------- Bối cảnh lớp học ----------

  private async tutorEngagement(tutorId: string, engagementId: string) {
    const e = await this.prisma.engagement.findUnique({
      where: { id: engagementId },
      include: {
        student: true,
        request: { select: { goalTagIds: true, description: true } },
        sessions: { where: { status: 'COMPLETED' }, orderBy: { startsAt: 'desc' }, take: 5 },
      },
    });
    if (!e || e.tutorId !== tutorId) throw notFound('Lớp học');
    return e;
  }

  private async studentContext(e: Awaited<ReturnType<AiService['tutorEngagement']>>) {
    const names = await this.catalog.lookup();
    const goals = (e.request?.goalTagIds ?? []).map((g) => names.goals.get(g)).filter(Boolean).join(', ');
    const recent = e.sessions.map((s) => `- ${vnDate(s.startsAt)}: ${s.topicsCovered.join('; ')}${s.tutorSummary ? ` — ${s.tutorSummary}` : ''}`).join('\n');
    return (
      P.tag('ten_hoc_sinh', givenName(e.student.fullName)) +
      P.tag('muc_tieu', goals) +
      P.tag('tinh_hinh_hoc_tap', [e.student.learningNotes, e.request?.description].filter(Boolean).join('\n')) +
      P.tag('cac_buoi_gan_day', recent)
    );
  }

  private async resolveTarget(user: AuthUser, input: { engagementId?: string | null; subjectId?: string; gradeLevelId?: string }) {
    const names = await this.catalog.lookup();
    if (input.engagementId) {
      const e = await this.tutorEngagement(user.id, input.engagementId);
      return { engagementId: e.id, subject: names.subjects.get(e.subjectId)!, grade: names.grades.get(e.gradeLevelId)!, context: await this.studentContext(e) };
    }
    const subject = names.subjects.get(input.subjectId!);
    const grade = names.grades.get(input.gradeLevelId!);
    if (!subject || !grade) throw badRequest('Môn học hoặc lớp không hợp lệ');
    return { engagementId: null, subject, grade, context: '' };
  }

  // ---------- Gia sư: giáo án ----------

  async lessonPlan(user: AuthUser, input: z3.infer<typeof aiLessonPlanSchema>) {
    const t = await this.resolveTarget(user, input);
    const prompt =
      `Soạn giáo án cho buổi dạy kèm.\n` +
      P.tag('mon', t.subject) + P.tag('lop', t.grade) + P.tag('chu_de', input.topic) +
      P.tag('thoi_luong_phut', input.durationMinutes) + P.tag('yeu_cau_them', input.notes) + t.context;
    return this.run(user, {
      feature: 'LESSON_PLAN', engagementId: t.engagementId, title: `${t.subject} ${t.grade}: ${input.topic}`,
      input: { ...input, subjectName: t.subject, gradeName: t.grade }, system: P.lessonPlanSystem, prompt, schema: P.lessonPlanSchema, effort: 'medium',
    });
  }

  // ---------- Gia sư: phiếu bài tập ----------

  async worksheet(user: AuthUser, input: z3.infer<typeof aiWorksheetSchema>) {
    const t = await this.resolveTarget(user, input);
    const prompt =
      `Soạn phiếu bài tập.\n` +
      P.tag('mon', t.subject) + P.tag('lop', t.grade) + P.tag('chu_de', input.topic) +
      P.tag('so_cau', input.questionCount) + P.tag('muc_do', AI_DIFFICULTY_LABELS[input.difficulty]) +
      P.tag('dang_cau_hoi', AI_FORMAT_LABELS[input.format]) + P.tag('yeu_cau_them', input.notes) + t.context;
    const res = await this.run(user, {
      feature: 'WORKSHEET', engagementId: t.engagementId, title: `${t.subject} ${t.grade}: ${input.topic}`,
      input: { ...input, subjectName: t.subject, gradeName: t.grade }, system: P.worksheetSystem, prompt, schema: P.worksheetSchema,
      // Đáp án phải đúng → cho model suy nghĩ kỹ hơn
      effort: 'high',
    });
    res.output.questions.forEach((q, i) => { q.number = i + 1; if (q.type !== 'MULTIPLE_CHOICE') q.choices = []; });
    return res;
  }

  // ---------- Gia sư: nhận xét buổi học ----------

  async sessionNote(user: AuthUser, input: { sessionId: string; roughNotes: string }) {
    const s = await this.prisma.lessonSession.findUnique({ where: { id: input.sessionId }, include: { engagement: { include: { student: true } } } });
    if (!s || s.tutorId !== user.id) throw notFound('Buổi học');
    const names = await this.catalog.lookup();
    const prompt =
      `Viết nhận xét buổi học gửi phụ huynh từ ghi chép của gia sư.\n` +
      P.tag('ten_hoc_sinh', givenName(s.engagement.student.fullName)) +
      P.tag('mon', names.subjects.get(s.engagement.subjectId)) + P.tag('lop', names.grades.get(s.engagement.gradeLevelId)) +
      P.tag('ngay_hoc', vnDate(s.startsAt)) + P.tag('buoi_hoc_thu', s.isTrial ? 'Có (buổi học thử đầu tiên)' : '') +
      P.tag('ghi_chep_cua_gia_su', input.roughNotes);
    const res = await this.run(user, {
      feature: 'SESSION_NOTE', engagementId: s.engagementId, title: `Nhận xét buổi ${vnDate(s.startsAt)}`,
      input, system: P.sessionNoteSystem, prompt, schema: P.sessionNoteSchema, effort: 'low',
    });
    res.output.topicsCovered = res.output.topicsCovered.map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 20);
    return res;
  }

  // ---------- Gia sư: viết hồ sơ ----------

  async profileWriter(user: AuthUser, input: { roughNotes: string }) {
    const p = await this.prisma.tutorProfile.findUnique({
      where: { userId: user.id },
      include: { subjects: true, credentials: { where: { status: { not: 'REJECTED' } } } },
    });
    if (!p) throw notFound('Hồ sơ gia sư');
    const names = await this.catalog.lookup();
    const bySubject = new Map<string, string[]>();
    for (const s of p.subjects) bySubject.set(s.subjectId, [...(bySubject.get(s.subjectId) ?? []), names.grades.get(s.gradeLevelId) ?? s.gradeLevelId]);
    const subjects = [...bySubject].map(([id, grades]) => `${names.subjects.get(id)} (${grades.join(', ')})`).join('; ');
    const prompt =
      `Viết tiêu đề và phần giới thiệu hồ sơ cho gia sư.\n` +
      P.tag('doi_tuong', LABELS.tutorType[p.tutorType]) +
      P.tag('hoc_van', p.educationSummary) +
      P.tag('so_nam_kinh_nghiem', p.yearsExperience || '') +
      P.tag('mon_va_lop_day', subjects) +
      P.tag('hinh_thuc', [p.teachesOnline && 'Online', p.teachesOffline && 'Tại nhà học sinh'].filter(Boolean).join(', ')) +
      P.tag('khu_vuc', p.provinceCode ? names.provinces.get(p.provinceCode) : '') +
      P.tag('bang_cap_chung_chi', p.credentials.filter((c) => c.type !== 'IDENTITY').map((c) => [c.title, c.issuer, c.score].filter(Boolean).join(' – ')).join('\n')) +
      P.tag('tieu_de_hien_tai', p.headline) + P.tag('gioi_thieu_hien_tai', p.bio) +
      P.tag('gia_su_tu_ke', input.roughNotes);
    const res = await this.run(user, {
      feature: 'PROFILE_WRITER', title: 'Viết hồ sơ', input, system: P.profileWriterSystem, prompt, schema: P.profileWriterSchema, effort: 'low',
    });
    res.output.headline = res.output.headline.trim().slice(0, 120);
    res.output.bio = res.output.bio.trim().slice(0, 3000);
    return res;
  }

  // ---------- Gia sư: tải CV lên → điền sẵn hồ sơ ----------

  /**
   * Đọc CV (PDF/Word/ảnh) và trả về gợi ý điền hồ sơ. KHÔNG tự lưu: gia sư xem lại rồi bấm lưu.
   * File CV không được lưu lại; thông tin liên hệ được che trước khi gửi cho AI và kiểm tra lại ở đầu ra.
   */
  async cvImport(user: AuthUser, file: { buffer: Buffer; originalname?: string } | undefined) {
    if (!file?.buffer?.length) throw badRequest('Chọn file CV để tải lên');
    const content = await extractCv(file.buffer);
    const names = await this.catalog.lookup();
    const list = (m: Map<string | number, string>) => [...m].map(([k, v]) => `${k}: ${v}`).join('\n');
    const prompt =
      `Đọc CV của gia sư và điền sẵn hồ sơ.\n` +
      P.tag('danh_muc_mon', list(names.subjects)) + P.tag('danh_muc_lop', list(names.grades)) +
      P.tag('danh_muc_muc_tieu', list(names.goals)) + P.tag('danh_muc_tinh', list(names.provinces)) +
      (content.kind === 'text' ? P.tag('cv', redactContacts(content.text)) : 'CV là ảnh chụp đính kèm.');
    const res = await this.run(user, {
      feature: 'CV_IMPORT', title: 'Điền hồ sơ từ CV',
      input: { fileName: (file.originalname ?? '').slice(0, 120), kind: content.kind, chars: content.kind === 'text' ? content.text.length : 0 },
      system: P.cvImportSystem, prompt, schema: P.cvImportSchema, effort: 'low',
      images: content.kind === 'image' ? [{ mediaType: content.mediaType, base64: content.base64 }] : undefined,
    });
    const o = res.output;
    if (!o.isCv) throw badRequest('File này có vẻ không phải CV. Hãy tải lên CV hoặc sơ yếu lý lịch của bạn.');
    // Kiểm tra lại đầu ra: chỉ giữ mã danh mục hợp lệ, số liệu trong khoảng hợp lý, không lọt thông tin liên hệ
    // Bỏ hẳn câu có thông tin liên hệ (hồ sơ công khai không nên có chữ "[đã ẩn]")
    const leaks = (x: string) => detectContactInfo(x) || redactContacts(x) !== x;
    const clean = (t: string, max: number) => t.split('\n')
      .map((line) => line.split(/(?<=[.!?])\s+/).filter((sentence) => !leaks(sentence)).join(' '))
      .join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
    const year = new Date().getFullYear();
    const subjects = o.subjects
      .filter((x) => names.subjects.has(x.subjectId))
      .map((x) => ({ subjectId: x.subjectId, gradeLevelIds: [...new Set(x.gradeLevelIds.filter((g) => names.grades.has(g)))] }))
      .filter((x) => x.gradeLevelIds.length)
      .slice(0, 10);
    const rate = o.suggestedHourlyRate ? Math.round(o.suggestedHourlyRate / 10_000) * 10_000 : null;
    return {
      id: res.id,
      output: {
        headline: clean(o.headline, 120),
        bio: clean(o.bio, 3000),
        tutorType: o.tutorType,
        educationSummary: clean(o.educationSummary, 200),
        yearsExperience: o.yearsExperience != null && o.yearsExperience >= 0 && o.yearsExperience <= 50 ? o.yearsExperience : null,
        subjects,
        goalTagIds: o.goalTagIds.filter((g) => names.goals.has(g)).slice(0, 15),
        teachesOnline: o.teachesOnline,
        teachesOffline: o.teachesOffline,
        provinceCode: o.provinceCode != null && names.provinces.has(o.provinceCode) ? o.provinceCode : null,
        gender: o.gender,
        birthYear: o.birthYear && o.birthYear >= 1940 && o.birthYear <= year - 16 ? o.birthYear : null,
        suggestedHourlyRate: rate && rate >= 50_000 && rate <= 2_000_000 ? rate : null,
        credentialsToUpload: o.credentialsToUpload.map((x) => clean(x, 160)).filter(Boolean).slice(0, 4),
        missing: o.missing.map((x) => clean(x, 200)).filter(Boolean).slice(0, 4),
      },
    };
  }

  // ---------- Báo cáo tiến bộ (phụ huynh & gia sư) ----------

  private async participant(userId: string, engagementId: string): Promise<{ e: Engagement; role: 'tutor' | 'parent' }> {
    const e = await this.prisma.engagement.findUnique({ where: { id: engagementId } });
    if (!e) throw notFound('Lớp học');
    if (e.tutorId === userId) return { e, role: 'tutor' };
    if (e.payerUserId === userId) return { e, role: 'parent' };
    const g = await this.prisma.studentGuardian.findUnique({ where: { studentId_guardianUserId: { studentId: e.studentId, guardianUserId: userId } } });
    if (g) return { e, role: 'parent' };
    const student = await this.prisma.studentProfile.findUnique({ where: { id: e.studentId } });
    if (student?.accountUserId === userId) return { e, role: 'parent' };
    throw notFound('Lớp học');
  }

  static readonly MIN_SESSIONS_FOR_REPORT = 2;

  private async reportState(engagementId: string) {
    const [completed, latest] = await Promise.all([
      this.prisma.lessonSession.findMany({ where: { engagementId, status: 'COMPLETED', tutorSummary: { not: null } }, orderBy: { startsAt: 'asc' } }),
      this.prisma.aiGeneration.findFirst({ where: { engagementId, feature: 'PROGRESS_REPORT', status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' } }),
    ]);
    const lastCompletedAt = completed.reduce<Date | null>((m, s) => (s.completedAt && (!m || s.completedAt > m) ? s.completedAt : m), null);
    const upToDate = !!latest && (!lastCompletedAt || latest.createdAt >= lastCompletedAt);
    return { completed, latest, upToDate };
  }

  async getProgressReport(user: AuthUser, engagementId: string) {
    await this.participant(user.id, engagementId);
    const { completed, latest, upToDate } = await this.reportState(engagementId);
    const enough = completed.length >= AiService.MIN_SESSIONS_FOR_REPORT;
    return {
      report: latest ? { id: latest.id, createdAt: latest.createdAt, output: latest.output, sessionCount: (latest.input as { sessionCount?: number })?.sessionCount ?? null } : null,
      upToDate,
      canGenerate: this.llm.enabled && enough && !upToDate,
      sessionsWithNotes: completed.length,
      minSessions: AiService.MIN_SESSIONS_FOR_REPORT,
      aiEnabled: this.llm.enabled,
    };
  }

  async generateProgressReport(user: AuthUser, engagementId: string) {
    const { e } = await this.participant(user.id, engagementId);
    const { completed, latest, upToDate } = await this.reportState(engagementId);
    // Không có buổi học mới kể từ lần tạo trước → dùng lại, không tốn chi phí
    if (latest && upToDate) return this.getProgressReport(user, engagementId);
    if (completed.length < AiService.MIN_SESSIONS_FOR_REPORT) {
      throw badRequest(`Cần ít nhất ${AiService.MIN_SESSIONS_FOR_REPORT} buổi học có nhận xét của gia sư để tạo báo cáo.`);
    }
    const [student, names, cancelled] = await Promise.all([
      this.prisma.studentProfile.findUniqueOrThrow({ where: { id: e.studentId } }),
      this.catalog.lookup(),
      this.prisma.lessonSession.findMany({ where: { engagementId, status: { in: ['CANCELLED', 'NO_SHOW_STUDENT', 'NO_SHOW_TUTOR'] } }, select: { status: true, cancelledById: true, isLateCancel: true } }),
    ]);
    const sessions = completed.slice(-30);
    const log = sessions.map((s) =>
      `Buổi ${vnDate(s.startsAt)}${s.isTrial ? ' (học thử)' : ''}: nội dung: ${s.topicsCovered.join('; ')}.` +
      ` Nhận xét: ${s.tutorSummary}${s.homework ? ` Bài về nhà: ${s.homework}` : ''}${s.studentEngagement ? ` Mức độ tập trung: ${s.studentEngagement}/5.` : ''}`).join('\n');
    const byStudent = cancelled.filter((c) => c.status === 'NO_SHOW_STUDENT' || (c.status === 'CANCELLED' && c.cancelledById && c.cancelledById !== e.tutorId)).length;
    const byTutor = cancelled.length - byStudent;
    const prompt =
      `Viết báo cáo tiến bộ học tập gửi phụ huynh.\n` +
      P.tag('ten_hoc_sinh', givenName(student.fullName)) +
      P.tag('mon', names.subjects.get(e.subjectId)) + P.tag('lop', names.grades.get(e.gradeLevelId)) +
      P.tag('giai_doan', `${vnDate(sessions[0].startsAt)} – ${vnDate(sessions[sessions.length - 1].startsAt)}`) +
      P.tag('chuyen_can', `Đã học ${completed.length} buổi. Buổi bị hủy/vắng do phía học sinh: ${byStudent}. Do phía gia sư: ${byTutor}.`) +
      P.tag('tinh_hinh_ban_dau', student.learningNotes) +
      P.tag('nhat_ky', log);
    await this.run(user, {
      feature: 'PROGRESS_REPORT', engagementId, title: `Báo cáo tiến bộ đến ${vnDate(new Date())}`,
      input: { sessionCount: completed.length }, system: P.progressReportSystem, prompt, schema: P.progressReportSchema, effort: 'medium',
    });
    return this.getProgressReport(user, engagementId);
  }

  // ---------- Phụ huynh: điền yêu cầu tìm gia sư ----------

  async requestAssist(user: AuthUser, input: { text: string }) {
    const cat = (await this.catalog.all()) as { subjects: { id: string; name: string }[]; grades: { id: string; name: string }[]; goals: { id: string; name: string }[] };
    const ids = { subjects: cat.subjects.map((s) => s.id), grades: cat.grades.map((g) => g.id), goals: cat.goals.map((g) => g.id) };
    const list = (items: { id: string; name: string }[]) => items.map((x) => `${x.id}: ${x.name}`).join('\n');
    const prompt =
      P.tag('danh_muc_mon', list(cat.subjects)) + P.tag('danh_muc_lop', list(cat.grades)) + P.tag('danh_muc_muc_tieu', list(cat.goals)) +
      P.tag('mo_ta_cua_phu_huynh', input.text);
    const res = await this.run(user, {
      feature: 'REQUEST_ASSIST', title: 'Điền yêu cầu tìm gia sư', input, system: P.requestAssistSystem, prompt,
      schema: P.requestAssistSchema(ids), effort: 'low',
    });
    const o = res.output;
    // Kiểm tra lại đầu ra trước khi đưa vào biểu mẫu
    o.preferredSlots = o.preferredSlots
      .filter((s) => s.dayOfWeek >= 0 && s.dayOfWeek <= 6 && s.startMinute >= 0 && s.endMinute <= 1440 && s.endMinute - s.startMinute >= 30)
      .slice(0, 21);
    if (o.sessionMinutes !== null && ![60, 90, 120].includes(o.sessionMinutes)) o.sessionMinutes = null;
    if (o.sessionsPerWeek !== null && (o.sessionsPerWeek < 1 || o.sessionsPerWeek > 7)) o.sessionsPerWeek = null;
    const okMoney = (v: number | null) => (v !== null && v >= 50_000 && v <= 2_000_000 ? Math.round(v / 10_000) * 10_000 : null);
    o.budgetMin = okMoney(o.budgetMin);
    o.budgetMax = okMoney(o.budgetMax);
    if (o.budgetMin && o.budgetMax && o.budgetMin > o.budgetMax) [o.budgetMin, o.budgetMax] = [o.budgetMax, o.budgetMin];
    o.goalTagIds = [...new Set(o.goalTagIds)].slice(0, 5);
    if (detectContactInfo(o.description)) o.description = '';
    o.description = o.description.slice(0, 2000);
    o.missing = o.missing.slice(0, 4);
    return { ...res, budgetText: o.budgetMin || o.budgetMax ? `${o.budgetMin ? formatVnd(o.budgetMin) : '?'} – ${o.budgetMax ? formatVnd(o.budgetMax) : '?'}/giờ` : null };
  }

  // ---------- Thư viện tài liệu của gia sư ----------

  async library(user: AuthUser, feature?: string) {
    const features: AiFeature[] = feature === 'LESSON_PLAN' || feature === 'WORKSHEET' ? [feature] : ['LESSON_PLAN', 'WORKSHEET'];
    return this.prisma.aiGeneration.findMany({
      where: { userId: user.id, feature: { in: features }, status: 'SUCCEEDED' },
      orderBy: [{ savedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 60,
      select: { id: true, feature: true, title: true, createdAt: true, savedAt: true, sharedAt: true, engagementId: true },
    });
  }

  async generation(user: AuthUser, id: string) {
    const g = await this.prisma.aiGeneration.findUnique({ where: { id } });
    if (!g || g.status !== 'SUCCEEDED') throw notFound('Tài liệu');
    if (g.userId === user.id) return { ...g, isOwner: true };
    // Người trong lớp xem được phiếu bài tập gia sư đã chia sẻ — không kèm đáp án
    if (g.sharedAt && g.engagementId) {
      await this.participant(user.id, g.engagementId);
      return { ...this.forStudent(g), isOwner: false };
    }
    throw notFound('Tài liệu');
  }

  private forStudent<T extends { feature: AiFeature; output: Prisma.JsonValue }>(g: T): T {
    if (g.feature !== 'WORKSHEET' || !g.output) return g;
    const o = g.output as unknown as P.WorksheetLike;
    return { ...g, output: { ...o, questions: o.questions.map((q) => ({ ...q, answer: '', solution: '' })) } as unknown as Prisma.JsonValue };
  }

  async setSaved(user: AuthUser, id: string, saved: boolean) {
    const g = await this.prisma.aiGeneration.findUnique({ where: { id } });
    if (!g || g.userId !== user.id || g.status !== 'SUCCEEDED') throw notFound('Tài liệu');
    return this.prisma.aiGeneration.update({ where: { id }, data: { savedAt: saved ? g.savedAt ?? new Date() : null }, select: { id: true, savedAt: true } });
  }

  async share(user: AuthUser, id: string, engagementId: string) {
    const g = await this.prisma.aiGeneration.findUnique({ where: { id } });
    if (!g || g.userId !== user.id || g.status !== 'SUCCEEDED') throw notFound('Tài liệu');
    if (g.feature !== 'WORKSHEET') throw badRequest('Chỉ chia sẻ được phiếu bài tập');
    const e = await this.prisma.engagement.findUnique({ where: { id: engagementId } });
    if (!e || e.tutorId !== user.id) throw forbidden();
    if (!['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'].includes(e.status)) throw badRequest('Lớp học đã kết thúc');
    const parents = await this.prisma.studentGuardian.findMany({ where: { studentId: e.studentId }, select: { guardianUserId: true } });
    const student = await this.prisma.studentProfile.findUnique({ where: { id: e.studentId }, select: { accountUserId: true } });
    const recipients = [e.payerUserId, ...parents.map((p) => p.guardianUserId), student?.accountUserId].filter((x): x is string => !!x);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.aiGeneration.update({ where: { id }, data: { engagementId, sharedAt: new Date(), savedAt: g.savedAt ?? new Date() }, select: { id: true, sharedAt: true, engagementId: true } });
      await this.notifications.notify(tx, recipients, {
        type: 'ai.worksheet_shared', title: 'Gia sư vừa gửi phiếu bài tập', body: g.title, link: `/lop-hoc/${engagementId}`,
      });
      return updated;
    });
  }

  async sharedForEngagement(user: AuthUser, engagementId: string) {
    await this.participant(user.id, engagementId);
    return this.prisma.aiGeneration.findMany({
      where: { engagementId, sharedAt: { not: null }, status: 'SUCCEEDED' },
      orderBy: { sharedAt: 'desc' },
      select: { id: true, feature: true, title: true, sharedAt: true },
    });
  }

  // ---------- Admin ----------

  async adminUsage() {
    const since = new Date(Date.now() - 30 * 86400_000);
    const [byFeature, month] = await Promise.all([
      this.prisma.aiGeneration.groupBy({ by: ['feature', 'status'], where: { createdAt: { gte: since } }, _count: true, _sum: { costMicroUsd: true } }),
      this.monthCostMicroUsd(),
    ]);
    const features = new Map<string, { feature: string; succeeded: number; failed: number; refused: number; costUsd: number }>();
    for (const r of byFeature) {
      const f = features.get(r.feature) ?? { feature: r.feature, succeeded: 0, failed: 0, refused: 0, costUsd: 0 };
      if (r.status === 'SUCCEEDED') f.succeeded += r._count; else if (r.status === 'REFUSED') f.refused += r._count; else f.failed += r._count;
      f.costUsd += (r._sum.costMicroUsd ?? 0) / 1_000_000;
      features.set(r.feature, f);
    }
    return { enabled: this.llm.enabled, provider: this.llm.name, model: this.llm.model, monthCostUsd: month / 1_000_000, monthlyBudgetUsd: config.aiMonthlyBudgetUsd, last30Days: [...features.values()] };
  }
}
