import { Injectable } from '@nestjs/common';
import {
  credentialSchema, normalizeVi, tutorAreasSchema, tutorAvailabilitySchema, tutorProfileSchema, tutorSubjectsSchema,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser } from '../../common/auth';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { FilesService } from '../files/files.service';

const QUALIFICATION_TYPES = ['DEGREE', 'STUDENT_CARD', 'TEACHING_CERT', 'LANGUAGE_CERT', 'TRANSCRIPT', 'AWARD'];

@Injectable()
export class TutorProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly files: FilesService,
  ) {}

  private async getProfile(userId: string) {
    const p = await this.prisma.tutorProfile.findUnique({
      where: { userId },
      include: {
        user: { select: { fullName: true, avatarFileId: true, phoneVerifiedAt: true } },
        subjects: true,
        goalTags: true,
        availability: { orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] },
        areas: true,
        credentials: { include: { files: { select: { fileId: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!p) throw notFound('Hồ sơ gia sư');
    return p;
  }

  /** Những gì còn thiếu để gửi duyệt — hiển thị như checklist cho gia sư. */
  checklist(p: Awaited<ReturnType<TutorProfileService['getProfile']>>) {
    const activeCreds = p.credentials.filter((c) => c.status !== 'REJECTED');
    return [
      { key: 'phone', label: 'Xác minh số điện thoại', done: !!p.user.phoneVerifiedAt },
      { key: 'avatar', label: 'Ảnh đại diện rõ mặt', done: !!p.user.avatarFileId },
      { key: 'profile', label: 'Thông tin giới thiệu & học phí', done: p.headline.length >= 10 && p.bio.length >= 100 && p.hourlyRate > 0 && !!p.provinceCode },
      { key: 'subjects', label: 'Môn và cấp lớp dạy', done: p.subjects.length > 0 },
      { key: 'availability', label: 'Lịch rảnh trong tuần', done: p.availability.length > 0 },
      { key: 'areas', label: 'Khu vực dạy tại nhà', done: !p.teachesOffline || p.areas.length > 0 },
      { key: 'identity', label: 'Giấy tờ tùy thân (CCCD)', done: activeCreds.some((c) => c.type === 'IDENTITY') },
      { key: 'qualification', label: 'Bằng cấp / thẻ sinh viên / chứng chỉ', done: activeCreds.some((c) => QUALIFICATION_TYPES.includes(c.type)) },
    ];
  }

  async me(userId: string) {
    const p = await this.getProfile(userId);
    const { user, ...profile } = p;
    return {
      ...profile,
      fullName: user.fullName,
      avatarUrl: this.files.publicUrl(user.avatarFileId),
      checklist: this.checklist(p),
    };
  }

  async updateProfile(userId: string, input: z.infer<typeof tutorProfileSchema>) {
    await this.catalog.assertValid({ provinceCode: input.provinceCode });
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorProfile.update({ where: { userId }, data: { ...input, gender: input.gender ?? null, birthYear: input.birthYear ?? null } });
      if (!input.teachesOffline) await tx.tutorServiceArea.deleteMany({ where: { tutorId: userId } });
      await this.refreshSearchText(tx, userId);
    });
    return this.me(userId);
  }

  async updateSubjects(userId: string, input: z.infer<typeof tutorSubjectsSchema>) {
    for (const item of input.items) await this.catalog.assertValid({ subjectId: item.subjectId, gradeLevelIds: item.gradeLevelIds });
    await this.catalog.assertValid({ goalTagIds: input.goalTagIds });
    await this.prisma.$transaction(async (tx) => {
      await tx.tutorSubject.deleteMany({ where: { tutorId: userId } });
      await tx.tutorSubject.createMany({
        data: input.items.flatMap((i) => [...new Set(i.gradeLevelIds)].map((g) => ({ tutorId: userId, subjectId: i.subjectId, gradeLevelId: g }))),
        skipDuplicates: true,
      });
      await tx.tutorGoalTag.deleteMany({ where: { tutorId: userId } });
      await tx.tutorGoalTag.createMany({ data: [...new Set(input.goalTagIds)].map((goalTagId) => ({ tutorId: userId, goalTagId })) });
      await this.refreshSearchText(tx, userId);
    });
    return this.me(userId);
  }

  async updateAvailability(userId: string, input: z.infer<typeof tutorAvailabilitySchema>) {
    const slots = [...input.slots].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute);
    for (let i = 1; i < slots.length; i++) {
      if (slots[i].dayOfWeek === slots[i - 1].dayOfWeek && slots[i].startMinute < slots[i - 1].endMinute) {
        throw badRequest('Các khung giờ trong cùng một ngày không được chồng nhau');
      }
    }
    await this.prisma.$transaction([
      this.prisma.tutorAvailability.deleteMany({ where: { tutorId: userId } }),
      this.prisma.tutorAvailability.createMany({ data: slots.map((s) => ({ tutorId: userId, ...s })) }),
    ]);
    return this.me(userId);
  }

  async updateAreas(userId: string, input: z.infer<typeof tutorAreasSchema>) {
    const profile = await this.prisma.tutorProfile.findUniqueOrThrow({ where: { userId } });
    if (!profile.provinceCode) throw badRequest('Hãy chọn tỉnh/thành trong phần thông tin trước');
    const codes = [...new Set(input.wardCodes)];
    const valid = await this.prisma.ward.count({ where: { code: { in: codes }, provinceCode: profile.provinceCode } });
    if (valid !== codes.length) throw badRequest('Phường/xã phải thuộc tỉnh/thành bạn đã chọn');
    await this.prisma.$transaction([
      this.prisma.tutorServiceArea.deleteMany({ where: { tutorId: userId } }),
      this.prisma.tutorServiceArea.createMany({ data: codes.map((wardCode) => ({ tutorId: userId, wardCode })) }),
    ]);
    return this.me(userId);
  }

  async addCredential(userId: string, input: z.infer<typeof credentialSchema>) {
    await this.files.assertOwnedPrivate(input.fileIds, userId);
    const count = await this.prisma.tutorCredential.count({ where: { tutorId: userId } });
    if (count >= 15) throw badRequest('Tối đa 15 giấy tờ');
    await this.prisma.tutorCredential.create({
      data: {
        tutorId: userId, type: input.type, title: input.title, issuer: input.issuer ?? null,
        issuedYear: input.issuedYear ?? null, score: input.score ?? null,
        files: { create: [...new Set(input.fileIds)].map((fileId) => ({ fileId })) },
      },
    });
    return this.me(userId);
  }

  async deleteCredential(userId: string, id: string) {
    const c = await this.prisma.tutorCredential.findFirst({ where: { id, tutorId: userId }, include: { files: true } });
    if (!c) throw notFound('Giấy tờ');
    if (c.status === 'VERIFIED') throw badRequest('Không thể xóa giấy tờ đã xác minh. Liên hệ hỗ trợ nếu cần.');
    await this.prisma.tutorCredential.delete({ where: { id } });
    for (const f of c.files) await this.files.purge(f.fileId);
    return this.me(userId);
  }

  async submit(user: AuthUser) {
    const p = await this.getProfile(user.id);
    if (!['DRAFT', 'REJECTED'].includes(p.status)) throw badRequest('Hồ sơ đã được gửi duyệt');
    const missing = this.checklist(p).filter((c) => !c.done);
    if (missing.length) throw badRequest(`Hồ sơ còn thiếu: ${missing.map((m) => m.label.toLowerCase()).join(', ')}`);
    await this.prisma.tutorProfile.update({
      where: { userId: user.id },
      data: { status: 'PENDING_REVIEW', submittedAt: new Date(), reviewNote: null },
    });
    return this.me(user.id);
  }

  /** Chuỗi tìm kiếm không dấu: tên, tiêu đề, học vấn, môn, cấp lớp, mục tiêu, tỉnh. */
  async refreshSearchText(tx: Tx, userId: string) {
    const p = await tx.tutorProfile.findUniqueOrThrow({
      where: { userId },
      include: { user: { select: { fullName: true } }, subjects: true, goalTags: true },
    });
    const names = await this.catalog.lookup();
    const parts = [
      p.user.fullName, p.headline, p.educationSummary,
      ...new Set(p.subjects.map((s) => names.subjects.get(s.subjectId) ?? '')),
      ...new Set(p.subjects.map((s) => names.grades.get(s.gradeLevelId) ?? '')),
      ...p.goalTags.map((g) => names.goals.get(g.goalTagId) ?? ''),
      p.provinceCode ? names.provinces.get(p.provinceCode) ?? '' : '',
    ];
    await tx.tutorProfile.update({ where: { userId }, data: { searchText: normalizeVi(parts.join(' ')) } });
  }
}
