import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  acceptInviteSchema, addDaysIso, ClassInviteInput, describeWeeklySchedule, sessionFee, vnDateIso,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, requirePhoneVerified } from '../../common/auth';
import { config } from '../../common/config';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { EngagementsService } from '../engagements/engagements.service';
import { FilesService } from '../files/files.service';
import { MessagingService } from '../messaging/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';

const INVITE_DAYS = 30;
/** Bảng chữ không gây nhầm lẫn (bỏ 0/O, 1/I/L) — dễ đọc khi gửi qua Zalo. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newCode() {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

const givenName = (full: string) => full.trim().split(/\s+/).pop() ?? full;

/**
 * Gia sư đưa học sinh đang dạy vào Learnly: tạo lời mời → gửi link cho phụ huynh → phụ huynh đồng ý thì lớp được tạo.
 * Lớp tự mời không qua học thử, không thu phí kết nối; gia sư dùng đủ công cụ (lịch, nhật ký, học phí, AI).
 */
@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly engagements: EngagementsService,
    private readonly messaging: MessagingService,
    private readonly notifications: NotificationsService,
    private readonly files: FilesService,
  ) {}

  private url(code: string) {
    return `${config.appUrl}/moi/${code}`;
  }

  async create(user: AuthUser, input: ClassInviteInput) {
    const tutor = await this.prisma.tutorProfile.findUnique({ where: { userId: user.id } });
    if (!tutor) throw forbidden('Chỉ gia sư mới tạo được lời mời');
    if (tutor.status === 'SUSPENDED' || tutor.status === 'REJECTED') throw forbidden('Tài khoản gia sư hiện không thể tạo lớp');
    await this.catalog.assertValid({ subjectId: input.subjectId, gradeLevelIds: [input.gradeLevelId] });
    const days = new Set(input.schedule.map((s) => s.dayOfWeek));
    if (days.size !== input.schedule.length) throw badRequest('Mỗi ngày trong tuần chỉ một buổi');
    if (input.schedule.some((s) => s.startMinute + input.sessionMinutes > 24 * 60)) throw badRequest('Giờ học vượt quá nửa đêm');
    const today = vnDateIso(new Date());
    if (input.startDate < addDaysIso(today, -60) || input.startDate > addDaysIso(today, 60)) throw badRequest('Ngày bắt đầu trong khoảng 60 ngày trước/sau hôm nay');
    const pending = await this.prisma.classInvite.count({ where: { tutorId: user.id, status: 'PENDING', expiresAt: { gt: new Date() } } });
    if (pending >= 30) throw badRequest('Bạn đang có quá nhiều lời mời chưa được chấp nhận. Hãy thu hồi bớt lời mời cũ.');

    const invite = await this.prisma.classInvite.create({
      data: {
        code: newCode(), tutorId: user.id, studentName: input.studentName, subjectId: input.subjectId, gradeLevelId: input.gradeLevelId,
        mode: input.mode, hourlyRate: input.hourlyRate, sessionMinutes: input.sessionMinutes, schedule: input.schedule,
        startDate: new Date(`${input.startDate}T00:00:00Z`), locationNote: input.locationNote ?? null, message: input.message ?? null,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86400_000),
      },
    });
    return { id: invite.id, code: invite.code, url: this.url(invite.code) };
  }

  async listMine(tutorId: string) {
    const names = await this.catalog.lookup();
    const items = await this.prisma.classInvite.findMany({ where: { tutorId }, orderBy: { createdAt: 'desc' }, take: 50 });
    return items.map((i) => ({
      id: i.id, code: i.code, url: this.url(i.code), studentName: i.studentName,
      subjectName: names.subjects.get(i.subjectId), gradeName: names.grades.get(i.gradeLevelId),
      status: i.status === 'PENDING' && i.expiresAt < new Date() ? 'EXPIRED' : i.status,
      engagementId: i.engagementId, createdAt: i.createdAt, expiresAt: i.expiresAt,
    }));
  }

  async revoke(tutorId: string, id: string) {
    const res = await this.prisma.classInvite.updateMany({ where: { id, tutorId, status: 'PENDING' }, data: { status: 'REVOKED' } });
    if (!res.count) throw badRequest('Lời mời không còn hiệu lực');
    return { ok: true };
  }

  /** Xem trước lời mời (công khai với người có link). Chỉ hiện tên gọi của học sinh. */
  async preview(code: string) {
    const i = await this.prisma.classInvite.findUnique({
      where: { code: code.toUpperCase() },
      include: { tutor: { include: { user: { select: { fullName: true, avatarFileId: true } } } } },
    });
    if (!i) throw notFound('Lời mời');
    const names = await this.catalog.lookup();
    const schedule = i.schedule as { dayOfWeek: number; startMinute: number }[];
    return {
      code: i.code,
      status: i.status === 'PENDING' && i.expiresAt < new Date() ? 'EXPIRED' : i.status,
      tutor: {
        id: i.tutorId, fullName: i.tutor.user.fullName, slug: i.tutor.status === 'APPROVED' ? i.tutor.slug : null,
        avatarUrl: this.files.publicUrl(i.tutor.user.avatarFileId), approved: i.tutor.status === 'APPROVED',
      },
      studentGivenName: givenName(i.studentName),
      subjectName: names.subjects.get(i.subjectId), gradeName: names.grades.get(i.gradeLevelId), gradeLevelId: i.gradeLevelId,
      mode: i.mode, hourlyRate: i.hourlyRate, sessionMinutes: i.sessionMinutes, feePerSession: sessionFee(i.hourlyRate, i.sessionMinutes),
      schedule, scheduleText: describeWeeklySchedule(schedule),
      startDate: i.startDate.toISOString().slice(0, 10), locationNote: i.locationNote, message: i.message,
      engagementId: i.engagementId,
    };
  }

  async accept(user: AuthUser, code: string, input: z.infer<typeof acceptInviteSchema>) {
    requirePhoneVerified(user);
    const invite = await this.prisma.classInvite.findUnique({ where: { code: code.toUpperCase() } });
    if (!invite) throw notFound('Lời mời');
    if (invite.tutorId === user.id) throw badRequest('Bạn không thể tự chấp nhận lời mời của mình. Hãy gửi link cho phụ huynh.');
    if (invite.status !== 'PENDING') throw badRequest(invite.status === 'ACCEPTED' ? 'Lời mời đã được chấp nhận' : 'Lời mời đã bị thu hồi');
    if (invite.expiresAt < new Date()) throw badRequest('Lời mời đã hết hạn. Hãy nhờ gia sư gửi lời mời mới.');

    let studentId = input.studentId;
    if (studentId) {
      const g = await this.prisma.studentGuardian.findUnique({ where: { studentId_guardianUserId: { studentId, guardianUserId: user.id } }, include: { student: true } });
      if (!g || g.student.deletedAt) throw badRequest('Học sinh không hợp lệ');
    } else {
      await this.catalog.assertValid({ gradeLevelIds: [input.student!.gradeLevelId] });
    }

    const engagementId = await this.prisma.$transaction(async (tx) => {
      // Khóa lạc quan: lời mời chỉ được chấp nhận một lần
      const claimed = await tx.classInvite.updateMany({ where: { id: invite.id, status: 'PENDING' }, data: { status: 'ACCEPTED', acceptedById: user.id, acceptedAt: new Date() } });
      if (!claimed.count) throw conflict('Lời mời vừa được cập nhật, vui lòng tải lại trang');
      if (!studentId) {
        const s = input.student!;
        if (s.relationship === 'SELF') {
          const own = await tx.studentProfile.findUnique({ where: { accountUserId: user.id } });
          if (own && !own.deletedAt) throw conflict('Bạn đã có hồ sơ học viên cho chính mình — hãy chọn hồ sơ đó');
        }
        const created = await tx.studentProfile.create({
          data: {
            fullName: s.fullName, birthYear: s.birthYear ?? null, gradeLevelId: s.gradeLevelId, schoolName: s.schoolName ?? null,
            learningNotes: s.learningNotes ?? null, accountUserId: s.relationship === 'SELF' ? user.id : null,
            consentByUserId: user.id, consentAt: new Date(),
            guardians: { create: { guardianUserId: user.id, relationship: s.relationship } },
          },
        });
        studentId = created.id;
      }
      // Người nhận lời mời là phụ huynh (hoặc học viên tự học): bổ sung vai trò nếu cần để dùng các trang phụ huynh
      const role = input.student?.relationship === 'SELF' ? 'STUDENT' : 'PARENT';
      await tx.userRole.upsert({ where: { userId_role: { userId: user.id, role } }, update: {}, create: { userId: user.id, role } });

      const now = new Date();
      const e = await tx.engagement.create({
        data: {
          origin: 'TUTOR_OWN', tutorId: invite.tutorId, studentId, payerUserId: user.id,
          subjectId: invite.subjectId, gradeLevelId: invite.gradeLevelId, mode: invite.mode,
          hourlyRate: invite.hourlyRate, sessionMinutes: invite.sessionMinutes, status: 'ACTIVE',
          startedAt: now, contactRevealedAt: now, locationNote: invite.locationNote,
        },
      });
      await tx.classInvite.update({ where: { id: invite.id }, data: { engagementId: e.id } });
      const startDate = invite.startDate.toISOString().slice(0, 10);
      const schedule = invite.schedule as { dayOfWeek: number; startMinute: number }[];
      await tx.engagementSchedule.createMany({
        data: schedule.map((s) => ({
          engagementId: e.id, dayOfWeek: s.dayOfWeek, startMinute: s.startMinute, durationMinutes: invite.sessionMinutes,
          effectiveFrom: invite.startDate,
        })),
      });
      const { created, skipped } = await this.engagements.generateSessions(tx, e, startDate);
      const conv = await tx.conversation.create({
        data: { kind: 'ENGAGEMENT', engagementId: e.id, participants: { create: [{ userId: invite.tutorId }, { userId: user.id }] } },
      });
      await this.messaging.systemMessage(tx, conv.id,
        `Lớp học đã được tạo trên Learnly. Đã xếp ${created} buổi cho các tuần tới${skipped ? ` (${skipped} buổi trùng lịch khác của gia sư — hai bên thống nhất lại giờ)` : ''}. ` +
        'Gia sư sẽ ghi nhận nội dung sau mỗi buổi; học phí hằng tháng được tổng hợp tự động.');
      await this.notifications.notify(tx, invite.tutorId, {
        type: 'invite.accepted', title: 'Phụ huynh đã nhận lời mời vào lớp',
        body: `Lớp của ${givenName(invite.studentName)} đã sẵn sàng trên Learnly.`, link: `/lop-hoc/${e.id}`,
      });
      return e.id;
    });
    return { engagementId };
  }
}
