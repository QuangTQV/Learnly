import { Controller, Get, Injectable, Module, Param, ParseIntPipe } from '@nestjs/common';
import { Public } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class CatalogService {
  private cache: { at: number; data: unknown } | null = null;
  private names: { at: number; subjects: Map<string, string>; grades: Map<string, string>; goals: Map<string, string>; provinces: Map<number, string> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async all() {
    if (this.cache && Date.now() - this.cache.at < 300_000) return this.cache.data;
    const [subjects, grades, goals, provinces] = await Promise.all([
      this.prisma.subject.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.gradeLevel.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.goalTag.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.province.findMany({ orderBy: { name: 'asc' } }),
    ]);
    const data = { subjects, grades, goals, provinces };
    this.cache = { at: Date.now(), data };
    return data;
  }

  wards(provinceCode: number) {
    return this.prisma.ward.findMany({ where: { provinceCode }, orderBy: { name: 'asc' }, select: { code: true, name: true } });
  }

  /** Bảng tra tên để hiển thị (ít thay đổi, cache 5 phút). */
  async lookup() {
    if (this.names && Date.now() - this.names.at < 300_000) return this.names;
    const [s, g, t, p] = await Promise.all([
      this.prisma.subject.findMany(), this.prisma.gradeLevel.findMany(), this.prisma.goalTag.findMany(), this.prisma.province.findMany(),
    ]);
    this.names = {
      at: Date.now(),
      subjects: new Map(s.map((x) => [x.id, x.name])),
      grades: new Map(g.map((x) => [x.id, x.name])),
      goals: new Map(t.map((x) => [x.id, x.name])),
      provinces: new Map(p.map((x) => [x.code, x.name])),
    };
    return this.names;
  }

  async assertValid(input: { subjectId?: string; gradeLevelIds?: string[]; goalTagIds?: string[]; provinceCode?: number | null; wardCode?: number | null }) {
    const names = await this.lookup();
    const bad = (m: string) => { throw badRequest(m); };
    if (input.subjectId && !names.subjects.has(input.subjectId)) bad('Môn học không hợp lệ');
    for (const g of input.gradeLevelIds ?? []) if (!names.grades.has(g)) bad('Cấp lớp không hợp lệ');
    for (const g of input.goalTagIds ?? []) if (!names.goals.has(g)) bad('Mục tiêu không hợp lệ');
    if (input.provinceCode && !names.provinces.has(input.provinceCode)) bad('Tỉnh/thành không hợp lệ');
    if (input.wardCode) {
      const ward = await this.prisma.ward.findUnique({ where: { code: input.wardCode } });
      if (!ward || (input.provinceCode && ward.provinceCode !== input.provinceCode)) bad('Phường/xã không hợp lệ');
    }
  }
}

@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Public()
  @Get()
  all() { return this.catalog.all(); }

  @Public()
  @Get('provinces/:code/wards')
  wards(@Param('code', ParseIntPipe) code: number) { return this.catalog.wards(code); }
}

@Module({ controllers: [CatalogController], providers: [CatalogService], exports: [CatalogService] })
export class CatalogModule {}
