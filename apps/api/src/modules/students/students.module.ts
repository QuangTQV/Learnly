import { Body, Controller, Delete, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { studentSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { ZodPipe } from '../../common/zod';
import { CatalogModule, CatalogService } from '../catalog/catalog.module';

type StudentInput = z.infer<typeof studentSchema>;

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogService) {}

  list(userId: string) {
    return this.prisma.studentProfile.findMany({
      where: { deletedAt: null, guardians: { some: { guardianUserId: userId } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Ném lỗi nếu user không phải người giám hộ của học sinh. */
  async assertGuardian(userId: string, studentId: string) {
    const link = await this.prisma.studentGuardian.findUnique({
      where: { studentId_guardianUserId: { studentId, guardianUserId: userId } },
      include: { student: true },
    });
    if (!link || link.student.deletedAt) throw notFound('Hồ sơ học sinh');
    return link.student;
  }

  async create(userId: string, input: StudentInput) {
    await this.catalog.assertValid({ gradeLevelIds: [input.gradeLevelId] });
    if (input.relationship === 'SELF') {
      const existing = await this.prisma.studentProfile.findUnique({ where: { accountUserId: userId } });
      if (existing && !existing.deletedAt) throw conflict('Bạn đã có hồ sơ học viên cho chính mình');
    }
    return this.prisma.studentProfile.create({
      data: {
        fullName: input.fullName,
        birthYear: input.birthYear ?? null,
        gradeLevelId: input.gradeLevelId,
        schoolName: input.schoolName ?? null,
        learningNotes: input.learningNotes ?? null,
        accountUserId: input.relationship === 'SELF' ? userId : null,
        consentByUserId: userId,
        consentAt: new Date(),
        guardians: { create: { guardianUserId: userId, relationship: input.relationship } },
      },
    });
  }

  async update(userId: string, id: string, input: StudentInput) {
    await this.assertGuardian(userId, id);
    await this.catalog.assertValid({ gradeLevelIds: [input.gradeLevelId] });
    return this.prisma.studentProfile.update({
      where: { id },
      data: {
        fullName: input.fullName, birthYear: input.birthYear ?? null, gradeLevelId: input.gradeLevelId,
        schoolName: input.schoolName ?? null, learningNotes: input.learningNotes ?? null,
      },
    });
  }

  async remove(userId: string, id: string) {
    await this.assertGuardian(userId, id);
    const active = await this.prisma.engagement.count({
      where: { studentId: id, status: { in: ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'] } },
    });
    if (active) throw badRequest('Học sinh đang có lớp học. Hãy kết thúc lớp trước khi xóa hồ sơ.');
    // Ẩn danh hóa dữ liệu cá nhân, giữ bản ghi để lịch sử lớp/đánh giá còn toàn vẹn
    await this.prisma.studentProfile.update({
      where: { id },
      data: { deletedAt: new Date(), fullName: 'Học sinh đã xóa', schoolName: null, learningNotes: null, birthYear: null, accountUserId: null },
    });
    return { ok: true };
  }
}

@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) { return this.students.list(user.id); }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(studentSchema)) body: StudentInput) {
    return this.students.create(user.id, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(studentSchema)) body: StudentInput) {
    return this.students.update(user.id, id, body);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.students.remove(user.id, id);
  }
}

@Module({ imports: [CatalogModule], controllers: [StudentsController], providers: [StudentsService], exports: [StudentsService] })
export class StudentsModule {}
