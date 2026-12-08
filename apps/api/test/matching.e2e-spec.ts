/**
 * Thuật toán đề xuất trên DB thật: lịch rảnh trừ lớp đang dạy, gia sư cùng tỉnh chưa đăng ký phường,
 * và tìm kiếm khớp theo đầu từ. Dùng môn Sinh học lớp 11 để không lẫn với dữ liệu của các file test khác.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RATE_LIMIT_PER_MIN = '10000';
process.env.STORAGE_LOCAL_DIR = require('os').tmpdir() + '/learnly-test-storage';
process.env.SMTP_URL = '';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { normalizeVi } from '@learnly/shared';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma.service';

const HANOI = 1;
const CAO_BANG = 4;
const BA_DINH = 4;
const NGOC_HA = 8;
const evening = (dow: number) => ({ dayOfWeek: dow, startMinute: 18 * 60, endMinute: 21 * 60 });

describe('Thuật toán đề xuất gia sư', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const ids: Record<string, string> = {};

  async function login(phone: string, role: 'TUTOR' | 'PARENT', fullName: string) {
    const u = await prisma.user.create({
      data: { phone: '+84' + phone.slice(1), fullName, passwordHash: await argon2.hash('MatKhau@123'), phoneVerifiedAt: new Date(), roles: { create: { role } } },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ phone, password: 'MatKhau@123' }).expect(200);
    return { id: u.id, agent };
  }

  /** Gia sư đã duyệt, dạy Sinh lớp 11 tối T3 & T5. */
  async function tutor(key: string, phone: string, over: { provinceCode: number; wards: number[]; ratingAvg: number; ratingCount: number; headline?: string; teachesOnline?: boolean }) {
    const t = await login(phone, 'TUTOR', `Gia sư ${key}`);
    const headline = over.headline ?? 'Gia sư Sinh học lớp 11';
    await prisma.tutorProfile.create({
      data: {
        userId: t.id, slug: `gs-${key}-${phone}`, headline, status: 'APPROVED', approvedAt: new Date(), hourlyRate: 200_000,
        teachesOnline: over.teachesOnline ?? false, teachesOffline: true, provinceCode: over.provinceCode, yearsExperience: 3,
        verifiedBadges: ['IDENTITY', 'DEGREE'], ratingAvg: over.ratingAvg, ratingCount: over.ratingCount, completedSessions: 40,
        searchText: normalizeVi(`Gia sư ${key} ${headline} Sinh học Lớp 11`),
        subjects: { create: { subjectId: 'sinh_hoc', gradeLevelId: 'lop_11' } },
        availability: { create: [evening(2), evening(4)] },
        areas: { create: over.wards.map((wardCode) => ({ wardCode })) },
      },
    });
    ids[key] = t.id;
    return t;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);

    // "busy": điểm uy tín cao nhất nhưng tối T3 đã có lớp cố định → chỉ còn khớp 1/2 buổi
    const busy = await tutor('busy', '0935200001', { provinceCode: HANOI, wards: [BA_DINH], ratingAvg: 5, ratingCount: 30 });
    await tutor('free', '0935200002', { provinceCode: HANOI, wards: [BA_DINH], ratingAvg: 4.6, ratingCount: 10 });
    await tutor('nearby', '0935200003', { provinceCode: HANOI, wards: [NGOC_HA], ratingAvg: 4.9, ratingCount: 20 });
    await tutor('far', '0935200004', { provinceCode: CAO_BANG, wards: [], ratingAvg: 5, ratingCount: 50, headline: 'Gia sư Sinh học lớp 12' });

    // Lớp gia sư tự mời đang học: tối T3 18:00–20:00 hằng tuần
    const parent = await login('0935200010', 'PARENT', 'Phụ huynh Lớp Cũ');
    const inv = await busy.agent.post('/api/tutor/me/invites').send({
      studentName: 'Học Sinh Cũ', subjectId: 'sinh_hoc', gradeLevelId: 'lop_11', mode: 'ONLINE', hourlyRate: 200_000, sessionMinutes: 120,
      schedule: [{ dayOfWeek: 2, startMinute: 18 * 60 }], startDate: new Date().toISOString().slice(0, 10),
    }).expect(201);
    await parent.agent.post(`/api/invites/${inv.body.code}/accept`)
      .send({ student: { fullName: 'Học Sinh Cũ', relationship: 'PARENT', gradeLevelId: 'lop_11', consent: true } }).expect(201);
  });

  afterAll(async () => { await app.close(); });

  it('đề xuất trừ lớp đang dạy, giữ gia sư cùng tỉnh ở sau, loại gia sư khác tỉnh', async () => {
    const { agent } = await login('0935200020', 'PARENT', 'Phụ huynh Mới');
    const student = await agent.post('/api/students').send({ fullName: 'Lê Thu Hà', relationship: 'PARENT', gradeLevelId: 'lop_11', consent: true }).expect(201);
    const created = await agent.post('/api/requests').send({
      studentId: student.body.id, subjectId: 'sinh_hoc', gradeLevelId: 'lop_11', goalTagIds: [],
      description: 'Con học lớp 11, cần củng cố Sinh học để thi tốt nghiệp.', mode: 'OFFLINE',
      provinceCode: HANOI, wardCode: BA_DINH, addressDetail: 'Ngõ 1 Kim Mã', budgetMin: 150_000, budgetMax: 250_000,
      sessionsPerWeek: 2, sessionMinutes: 90, preferredSlots: [evening(2), evening(4)],
    }).expect(201);
    const detail = await agent.get(`/api/requests/${created.body.id}`).expect(200);
    const order = detail.body.suggestions.map((s: { tutor: { id: string } }) => s.tutor.id);
    const reasonsOf = (key: string) => detail.body.suggestions.find((s: { tutor: { id: string } }) => s.tutor.id === ids[key]).reasons as string[];

    expect(order).not.toContain(ids.far);
    // "free" đứng đầu dù "busy" có đánh giá cao hơn: busy chỉ còn rảnh 1/2 buổi
    expect(order.indexOf(ids.free)).toBe(0);
    expect(order.indexOf(ids.busy)).toBeGreaterThan(order.indexOf(ids.free));
    expect(reasonsOf('busy')).toContain('Lịch rảnh khớp 1/2 buổi/tuần bạn cần');
    // Gia sư cùng Hà Nội nhưng chưa nhận dạy Ba Đình: vẫn được đề xuất, kèm lưu ý
    expect(order).toContain(ids.nearby);
    expect(reasonsOf('nearby').join(' ')).toContain('cùng tỉnh/thành');
    expect(reasonsOf('free')).toContain('Nhận dạy tại phường/xã của bạn');
  });

  it('admin xem được chất lượng đề xuất theo phiên bản thuật toán', async () => {
    const admin = await prisma.user.create({
      data: { phone: '+84935200099', fullName: 'Admin Đo Lường', passwordHash: await argon2.hash('MatKhau@123'), phoneVerifiedAt: new Date(), roles: { create: { role: 'ADMIN' } } },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ phone: '0935200099', password: 'MatKhau@123' }).expect(200);
    const m = await agent.get('/api/admin/matching/metrics?days=30').expect(200);
    expect(m.body.days).toBe(30);
    expect(m.body.byVersion.find((v: { version: string }) => v.version === 'rules-v2').shown).toBeGreaterThanOrEqual(2);
    expect(m.body.criteria.map((c: { key: string }) => c.key)).toContain('schedule');
    await request(app.getHttpServer()).get('/api/admin/matching/metrics').expect(401);
    expect(admin.id).toBeTruthy();
  });

  it('tìm kiếm hiểu câu tự nhiên: môn + lớp thành bộ lọc, phần còn lại chỉ để xếp hạng', async () => {
    const res = await request(app.getHttpServer()).get('/api/tutors').query({ q: 'con cần học sinh học lớp 11, yếu phần di truyền' }).expect(200);
    expect(res.body.interpreted).toMatchObject({ subjectId: 'sinh_hoc', gradeLevelId: 'lop_11', mode: null, provinceCode: null });
    expect(res.body.items.map((t: { id: string }) => t.id)).toEqual(expect.arrayContaining([ids.free, ids.far]));
    // "lớp 1" là lớp 1, không khớp nhầm gia sư lớp 11
    const none = await request(app.getHttpServer()).get('/api/tutors').query({ q: 'sinh học lớp 1' }).expect(200);
    expect(none.body.items.map((t: { id: string }) => t.id)).not.toContain(ids.far);
  });

  it('tìm kiếm chịu được gõ sai: sai tên môn vẫn hiểu, sai tên người vẫn ra đúng người đầu tiên', async () => {
    const typo = await request(app.getHttpServer()).get('/api/tutors').query({ q: 'sinh hocc lop 11' }).expect(200);
    expect(typo.body.interpreted?.subjectId).toBe('sinh_hoc');
    const first = await prisma.user.findUniqueOrThrow({ where: { id: ids.free }, select: { fullName: true } });
    const misspelled = normalizeVi(first.fullName).replace(/(\w)(\w)$/, '$2$1'); // đảo 2 chữ cuối
    const byName = await request(app.getHttpServer()).get('/api/tutors').query({ q: misspelled }).expect(200);
    expect(byName.body.items[0]?.id).toBe(ids.free);
  });
});
