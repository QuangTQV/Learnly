/**
 * Kiểm thử toàn bộ luồng nghiệp vụ MVP trên database thật (không mock):
 * gia sư đăng ký → xác minh → admin duyệt → phụ huynh đăng nhu cầu → matching → mời → nhận lời
 * → đặt học thử → ghi nhận → học chính thức → phí kết nối → thanh toán → đánh giá.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RATE_LIMIT_PER_MIN = '10000';
process.env.STORAGE_LOCAL_DIR = require('os').tmpdir() + '/learnly-test-storage';
process.env.SMTP_URL = '';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma.service';
import { OtpService } from '../src/modules/auth/otp.service';
import { JobsService } from '../src/modules/jobs/jobs.service';
import { JobsModule } from '../src/modules/jobs/jobs.module';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const HANOI = 1;
const BA_DINH = 4;
const evening = (dow: number) => ({ dayOfWeek: dow, startMinute: 18 * 60, endMinute: 21 * 60 });

describe('Luồng MVP end-to-end', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let otp: OtpService;
  let jobs: JobsService;
  const tutor = () => request.agent(app.getHttpServer());
  let tutorAgent: ReturnType<typeof tutor>;
  let parentAgent: ReturnType<typeof tutor>;
  let adminAgent: ReturnType<typeof tutor>;
  let strangerAgent: ReturnType<typeof tutor>;
  let tutorId: string;
  let tutorSlug: string;
  let requestId: string;
  let applicationId: string;
  let engagementId: string;
  let conversationId: string;
  let adminId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule, JobsModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    otp = app.get(OtpService);
    jobs = app.get(JobsService);
    tutorAgent = request.agent(app.getHttpServer());
    parentAgent = request.agent(app.getHttpServer());
    adminAgent = request.agent(app.getHttpServer());
    strangerAgent = request.agent(app.getHttpServer());

    const admin = await prisma.user.create({
      data: { phone: '+84900000099', fullName: 'Admin Test', passwordHash: await argon2.hash('Admin@12345'), phoneVerifiedAt: new Date(), roles: { create: { role: 'ADMIN' } } },
    });
    expect(admin.id).toBeDefined();
    adminId = admin.id;
    await adminAgent.post('/api/auth/login').send({ phone: '0900000099', password: 'Admin@12345' }).expect(200);
  });

  afterAll(async () => { await app.close(); });

  async function registerAndVerify(agent: ReturnType<typeof tutor>, phone: string, fullName: string, role: string) {
    const res = await agent.post('/api/auth/register').send({ phone, password: 'MatKhau@123', fullName, role, acceptTerms: true }).expect(201);
    expect(res.body.phoneVerified).toBe(false);
    await agent.post('/api/auth/verify-phone').send({ code: '000000' }).expect(400);
    const verified = await agent.post('/api/auth/verify-phone').send({ code: otp.lastCodeForTest }).expect(200);
    expect(verified.body.phoneVerified).toBe(true);
    return res.body.id as string;
  }

  it('từ chối đăng ký SĐT không hợp lệ và SĐT trùng', async () => {
    await strangerAgent.post('/api/auth/register').send({ phone: '12345', password: 'MatKhau@123', fullName: 'A B', role: 'PARENT', acceptTerms: true }).expect(400);
    await registerAndVerify(strangerAgent, '0977000003', 'Người Lạ', 'PARENT');
    const dup = await request(app.getHttpServer()).post('/api/auth/register')
      .send({ phone: '+84977000003', password: 'MatKhau@123', fullName: 'Trùng', role: 'PARENT', acceptTerms: true }).expect(409);
    expect(dup.body.message).toContain('đã được đăng ký');
  });

  it('gia sư hoàn thiện hồ sơ và gửi duyệt', async () => {
    tutorId = await registerAndVerify(tutorAgent, '0912000001', 'Nguyễn Thị Lan', 'TUTOR');

    // Chưa đủ hồ sơ thì không gửi duyệt được
    const early = await tutorAgent.post('/api/tutor/me/submit').expect(400);
    expect(early.body.message).toContain('còn thiếu');

    const avatar = await tutorAgent.post('/api/files?purpose=AVATAR').attach('file', PNG, 'a.png').expect(201);
    await tutorAgent.patch('/api/auth/me').send({ avatarFileId: avatar.body.id }).expect(200);
    await tutorAgent.post('/api/files?purpose=AVATAR').attach('file', Buffer.from('not an image'), 'x.png').expect(400);

    await tutorAgent.put('/api/tutor/me').send({
      headline: 'Gia sư Toán THCS – ôn thi vào 10',
      bio: 'Mình là sinh viên năm 3 ĐH Sư phạm Hà Nội, 3 năm kèm Toán lớp 8–9, giúp nhiều bạn mất gốc lấy lại căn bản và đỗ vào lớp 10 công lập.',
      tutorType: 'UNIVERSITY_STUDENT', educationSummary: 'SV năm 3 ĐH Sư phạm Hà Nội – Sư phạm Toán',
      yearsExperience: 3, teachesOnline: true, teachesOffline: true, hourlyRate: 200_000, provinceCode: HANOI, isAcceptingStudents: true,
    }).expect(200);
    await tutorAgent.put('/api/tutor/me/subjects').send({ items: [{ subjectId: 'toan', gradeLevelIds: ['lop_8', 'lop_9'] }], goalTagIds: ['on_thi_vao_10', 'mat_goc'] }).expect(200);
    await tutorAgent.put('/api/tutor/me/availability').send({ slots: [evening(2), evening(4), evening(6)] }).expect(200);
    await tutorAgent.put('/api/tutor/me/availability').send({ slots: [evening(2), { dayOfWeek: 2, startMinute: 19 * 60, endMinute: 22 * 60 }] }).expect(400);
    await tutorAgent.put('/api/tutor/me/areas').send({ wardCodes: [BA_DINH, 8] }).expect(200);

    const idFile = await tutorAgent.post('/api/files?purpose=CREDENTIAL').attach('file', PNG, 'cccd.png').expect(201);
    const degreeFile = await tutorAgent.post('/api/files?purpose=CREDENTIAL').attach('file', PNG, 'the-sv.png').expect(201);
    await tutorAgent.post('/api/tutor/me/credentials').send({ type: 'IDENTITY', title: 'CCCD', fileIds: [idFile.body.id] }).expect(201);
    const me = await tutorAgent.post('/api/tutor/me/credentials').send({ type: 'STUDENT_CARD', title: 'Thẻ sinh viên ĐHSP HN', issuer: 'ĐHSP Hà Nội', fileIds: [degreeFile.body.id] }).expect(201);
    expect(me.body.checklist.every((c: { done: boolean }) => c.done)).toBe(true);

    // File giấy tờ riêng tư: người khác không xem được
    await strangerAgent.get(`/api/files/${idFile.body.id}`).expect(403);
    await tutorAgent.get(`/api/files/${idFile.body.id}`).expect(200);

    const submitted = await tutorAgent.post('/api/tutor/me/submit').expect(201);
    expect(submitted.body.status).toBe('PENDING_REVIEW');
    tutorSlug = submitted.body.slug;
  });

  it('admin xác minh giấy tờ và duyệt hồ sơ', async () => {
    await tutorAgent.get('/api/admin/overview').expect(403);
    const overview = await adminAgent.get('/api/admin/overview').expect(200);
    expect(overview.body.queues.pendingTutors).toBe(1);

    // Chưa xác minh giấy tờ thì không duyệt được
    await adminAgent.post(`/api/admin/tutors/${tutorId}/approve`).expect(400);
    const detail = await adminAgent.get(`/api/admin/tutors/${tutorId}`).expect(200);
    for (const c of detail.body.credentials) {
      await adminAgent.get(`/api/files/${c.files[0].id}`).expect(200);
      await adminAgent.post(`/api/admin/credentials/${c.id}/review`).send({ verdict: 'VERIFIED' }).expect(201);
    }
    await adminAgent.post(`/api/admin/tutors/${tutorId}/approve`).expect(201);
    const audit = await prisma.auditLog.findMany({ where: { action: 'file.view' } });
    expect(audit.length).toBe(2); // mọi lượt admin xem giấy tờ đều được ghi lại

    const profile = await request(app.getHttpServer()).get(`/api/tutors/by-slug/${tutorSlug}`).expect(200);
    expect(profile.body.verifiedBadges.sort()).toEqual(['IDENTITY', 'STUDENT_CARD']);
    expect(profile.body.credentials.map((c: { type: string }) => c.type)).toEqual(['STUDENT_CARD']); // không lộ CCCD
    expect(JSON.stringify(profile.body)).not.toContain('0912000001');
  });

  it('tìm kiếm không dấu ra đúng gia sư', async () => {
    const res = await request(app.getHttpServer()).get('/api/tutors').query({ q: 'toan lop 9 ha noi', mode: 'OFFLINE', wardCode: BA_DINH }).expect(200);
    expect(res.body.items.map((t: { id: string }) => t.id)).toEqual([tutorId]);
    const none = await request(app.getHttpServer()).get('/api/tutors').query({ subjectId: 'hoa_hoc' }).expect(200);
    expect(none.body.total).toBe(0);
  });

  it('phụ huynh đăng nhu cầu và nhận đề xuất kèm lý do', async () => {
    await registerAndVerify(parentAgent, '0987000002', 'Trần Văn Minh', 'PARENT');
    await parentAgent.post('/api/students').send({ fullName: 'Trần Bảo An', relationship: 'PARENT', gradeLevelId: 'lop_9', consent: false }).expect(400);
    const student = await parentAgent.post('/api/students').send({
      fullName: 'Trần Bảo An', relationship: 'PARENT', gradeLevelId: 'lop_9', birthYear: 2012, learningNotes: 'Yếu hình học', consent: true,
    }).expect(201);

    const created = await parentAgent.post('/api/requests').send({
      studentId: student.body.id, subjectId: 'toan', gradeLevelId: 'lop_9', goalTagIds: ['on_thi_vao_10'],
      description: 'Con học lớp 9, yếu phần hình học, cần ôn thi vào 10 công lập.', mode: 'OFFLINE',
      provinceCode: HANOI, wardCode: BA_DINH, addressDetail: 'Ngõ 12 Đội Cấn', budgetMin: 150_000, budgetMax: 250_000,
      sessionsPerWeek: 2, sessionMinutes: 90, preferredSlots: [evening(2), evening(4)],
    }).expect(201);
    requestId = created.body.id;

    const detail = await parentAgent.get(`/api/requests/${requestId}`).expect(200);
    expect(detail.body.suggestions).toHaveLength(1);
    expect(detail.body.suggestions[0].tutor.id).toBe(tutorId);
    expect(detail.body.suggestions[0].reasons).toContain('Lịch rảnh khớp đủ 2 buổi/tuần bạn cần');

    // Gia sư được báo và thấy lớp trong bảng tin — không thấy tên học sinh/địa chỉ chi tiết
    const feed = await tutorAgent.get('/api/tutor/requests/feed').expect(200);
    expect(feed.body.map((r: { id: string }) => r.id)).toContain(requestId);
    expect(JSON.stringify(feed.body)).not.toContain('Đội Cấn');
    expect(JSON.stringify(feed.body)).not.toContain('Bảo An');

    // Người ngoài không xem được nhu cầu
    await strangerAgent.get(`/api/requests/${requestId}`).expect(404);
  });

  it('mời → gia sư nhận lời → chat có cảnh báo liên hệ → đặt học thử', async () => {
    await parentAgent.post(`/api/requests/${requestId}/invite`).send({ tutorId, message: 'Cô dạy con em được không ạ?' }).expect(201);
    const apps = await tutorAgent.get('/api/tutor/applications').expect(200);
    applicationId = apps.body[0].id;
    conversationId = apps.body[0].conversationId;

    // Chưa nhận lời thì phụ huynh chưa đặt lịch được
    const slotsEarly = await parentAgent.get(`/api/tutors/${tutorId}/free-slots?duration=90`).expect(200);
    await parentAgent.post(`/api/applications/${applicationId}/accept`).send({ trialStartsAt: slotsEarly.body[0].startsAt }).expect(400);

    await tutorAgent.post(`/api/applications/${applicationId}/tutor-confirm`).send({ message: 'Dạ được ạ, em sẽ kiểm tra đầu vào buổi đầu.' }).expect(201);

    const warn = await parentAgent.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Cô cho xin sdt 0912 345 678 nhé' }).expect(201);
    expect(warn.body.warning).toContain('không được Learnly bảo vệ');
    await strangerAgent.get(`/api/conversations/${conversationId}/messages`).expect(404);

    // Giờ ngoài lịch rảnh bị từ chối
    await parentAgent.post(`/api/applications/${applicationId}/accept`).send({ trialStartsAt: new Date(Date.now() + 3 * 86400_000).toISOString().replace(/T.*/, 'T03:00:00.000Z') }).expect(400);

    const slots = await parentAgent.get(`/api/tutors/${tutorId}/free-slots?duration=90`).expect(200);
    const accepted = await parentAgent.post(`/api/applications/${applicationId}/accept`).send({ trialStartsAt: slots.body[0].startsAt }).expect(201);
    engagementId = accepted.body.engagementId;

    const engagement = await parentAgent.get(`/api/engagements/${engagementId}`).expect(200);
    expect(engagement.body.status).toBe('TRIAL_SCHEDULED');
    expect(engagement.body.tutor.phone).toBe('+84912000001'); // lộ liên hệ sau khi đặt học thử
    expect(engagement.body.location.addressDetail).toBe('Ngõ 12 Đội Cấn');

    // Sau khi đã lộ liên hệ thì không cảnh báo nữa
    const ok = await tutorAgent.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Số của em là 0912000001 ạ' }).expect(201);
    expect(ok.body.warning).toBeNull();

    // Không thể đặt buổi trùng giờ (ràng buộc DB chống trùng lịch)
    await parentAgent.post(`/api/engagements/${engagementId}/sessions`).send({ startsAt: slots.body[0].startsAt }).expect(400);
    const freeAfter = await parentAgent.get(`/api/tutors/${tutorId}/free-slots?duration=90`).expect(200);
    expect(freeAfter.body.map((s: { startsAt: string }) => s.startsAt)).not.toContain(slots.body[0].startsAt);

    await strangerAgent.get(`/api/engagements/${engagementId}`).expect(404);
  });

  it('ghi nhận học thử → học chính thức → sinh lịch → phí kết nối', async () => {
    const trial = await prisma.lessonSession.findFirstOrThrow({ where: { engagementId, isTrial: true } });
    await tutorAgent.post(`/api/sessions/${trial.id}/complete`).send({ tutorSummary: 'Kiểm tra đầu vào: nắm đại số tốt, hình học yếu.', topicsCovered: ['Kiểm tra đầu vào'] }).expect(400);
    // Mô phỏng thời gian trôi qua: buổi thử đã diễn ra
    await prisma.lessonSession.update({ where: { id: trial.id }, data: { startsAt: new Date(Date.now() - 2 * 3600_000), endsAt: new Date(Date.now() - 30 * 60_000) } });
    await parentAgent.post(`/api/sessions/${trial.id}/complete`).send({ tutorSummary: 'x'.repeat(30), topicsCovered: ['a'] }).expect(403);
    await tutorAgent.post(`/api/sessions/${trial.id}/complete`).send({
      tutorSummary: 'Kiểm tra đầu vào: nắm đại số tốt, hình học (đường tròn) còn yếu.', topicsCovered: ['Kiểm tra đầu vào', 'Đường tròn'], homework: 'Bài 1–5 SGK',
    }).expect(201);
    expect((await parentAgent.get(`/api/engagements/${engagementId}`)).body.status).toBe('TRIAL_COMPLETED');

    const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await parentAgent.post(`/api/engagements/${engagementId}/trial-decision`).send({
      continue: true, feedback: 'Con thích cách cô giảng', startDate: today,
      schedule: [{ dayOfWeek: 2, startMinute: 18 * 60 + 30 }, { dayOfWeek: 4, startMinute: 18 * 60 + 30 }],
    }).expect(201);

    const e = await parentAgent.get(`/api/engagements/${engagementId}`).expect(200);
    expect(e.body.status).toBe('ACTIVE');
    const upcoming = e.body.sessions.filter((s: { status: string; isTrial: boolean }) => s.status === 'SCHEDULED' && !s.isTrial);
    expect(upcoming.length).toBeGreaterThanOrEqual(7);
    expect(upcoming.length).toBeLessThanOrEqual(9);

    // 200k × 1.5h × 2 buổi × 4 tuần = 2.4tr → 25% = 600k
    const orders = await tutorAgent.get('/api/orders/mine').expect(200);
    expect(orders.body).toHaveLength(1);
    expect(orders.body[0].amount).toBe(600_000);

    // Job sinh lịch chạy lại không tạo trùng
    await jobs.runGenerateSessions();
    const after = await prisma.lessonSession.count({ where: { engagementId, isTrial: false } });
    expect(after).toBe(upcoming.length);
  });

  it('thanh toán phí kết nối (chuyển khoản VietQR + admin đối soát, idempotent)', async () => {
    const [order] = (await tutorAgent.get('/api/orders/mine')).body;
    const checkout = await tutorAgent.post(`/api/orders/${order.id}/checkout`).expect(201);
    expect(checkout.body.transferContent).toBe(`LEARNLY ${order.orderCode}`);
    expect(checkout.body.qrImageUrl).toContain('img.vietqr.io');
    await parentAgent.post(`/api/orders/${order.id}/checkout`).expect(404);

    await adminAgent.post(`/api/admin/orders/${order.id}/mark-paid`).send({ reference: 'FT2612070001' }).expect(201);
    await adminAgent.post(`/api/admin/orders/${order.id}/mark-paid`).send({ reference: 'FT2612070001' }).expect(201);
    const paid = (await tutorAgent.get('/api/orders/mine')).body[0];
    expect(paid.status).toBe('PAID');
    expect(await prisma.paymentTransaction.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('webhook PayOS sai chữ ký bị từ chối', async () => {
    process.env.PAYOS_CHECKSUM_KEY = 'test-key';
    await request(app.getHttpServer()).post('/api/payments/payos/webhook').send({ data: { orderCode: 1, amount: 1, code: '00' }, signature: 'bad' }).expect(400);
  });

  it('đánh giá đã xác thực cập nhật điểm gia sư; đánh giá thấp chờ kiểm duyệt', async () => {
    await strangerAgent.post(`/api/engagements/${engagementId}/review`).send({ rating: 1, comment: 'Đánh giá ác ý từ người lạ' }).expect(404);
    await parentAgent.post(`/api/engagements/${engagementId}/review`).send({
      rating: 5, criteria: { expertise: 5, punctuality: 5, communication: 5 }, comment: 'Cô dạy dễ hiểu, con tiến bộ rõ phần hình học.',
    }).expect(201);
    const profile = await request(app.getHttpServer()).get(`/api/tutors/by-slug/${tutorSlug}`).expect(200);
    expect(profile.body.ratingAvg).toBe(5);
    expect(profile.body.ratingCount).toBe(1);
    expect(profile.body.reviews[0].authorName).toBe('Minh T.');

    const low = await parentAgent.post(`/api/engagements/${engagementId}/review`).send({ rating: 2, comment: 'Gia sư hay đến muộn.' }).expect(201);
    expect(low.body.status).toBe('PENDING_MODERATION');
    expect((await request(app.getHttpServer()).get(`/api/tutors/by-slug/${tutorSlug}`)).body.ratingCount).toBe(0);
  });

  it('hủy muộn bị ghi nhận; khiếu nại buổi học không diễn ra được admin xử lý', async () => {
    const next = await prisma.lessonSession.findFirstOrThrow({ where: { engagementId, status: 'SCHEDULED' }, orderBy: { startsAt: 'asc' } });
    await prisma.lessonSession.update({ where: { id: next.id }, data: { startsAt: new Date(Date.now() + 3 * 3600_000), endsAt: new Date(Date.now() + 4.5 * 3600_000) } });
    const cancelled = await tutorAgent.post(`/api/sessions/${next.id}/cancel`).send({ reason: 'Em bị ốm đột xuất' }).expect(201);
    expect(cancelled.body.lateCancel).toBe(true);
    expect((await prisma.tutorProfile.findUniqueOrThrow({ where: { userId: tutorId } })).lateCancelCount).toBe(1);

    const s2 = await prisma.lessonSession.findFirstOrThrow({ where: { engagementId, status: 'SCHEDULED' }, orderBy: { startsAt: 'asc' } });
    await prisma.lessonSession.update({ where: { id: s2.id }, data: { startsAt: new Date(Date.now() - 5 * 3600_000), endsAt: new Date(Date.now() - 3.5 * 3600_000) } });
    await parentAgent.post('/api/disputes').send({ engagementId, sessionId: s2.id, type: 'NO_SHOW', description: 'Gia sư không đến buổi học mà không báo trước.' }).expect(201);
    expect((await prisma.lessonSession.findUniqueOrThrow({ where: { id: s2.id } })).status).toBe('DISPUTED');

    const cases = await adminAgent.get('/api/admin/cases').expect(200);
    await adminAgent.post(`/api/admin/disputes/${cases.body.disputes[0].id}/resolve`).send({ status: 'RESOLVED', resolution: 'Xác nhận gia sư vắng, đã nhắc nhở.' }).expect(201);
    expect((await prisma.lessonSession.findUniqueOrThrow({ where: { id: s2.id } })).status).toBe('NO_SHOW_TUTOR');
  });

  it('job nền: nhắc lịch, tự xác nhận buổi học, báo admin nhu cầu thiếu gia sư', async () => {
    // Buổi học trong 24h tới được nhắc đúng 1 lần
    const s = await prisma.lessonSession.findFirstOrThrow({ where: { engagementId, status: 'SCHEDULED' }, orderBy: { startsAt: 'asc' } });
    await prisma.lessonSession.update({ where: { id: s.id }, data: { startsAt: new Date(Date.now() + 5 * 3600_000), endsAt: new Date(Date.now() + 6.5 * 3600_000), remindedDayAt: null } });
    await jobs.runSessionLifecycle();
    await jobs.runSessionLifecycle();
    expect(await prisma.notification.count({ where: { type: 'session.reminder_day', userId: tutorId } })).toBe(1);

    // Nhu cầu mới tạo > 24h chưa có gia sư → báo admin
    const student = await prisma.studentProfile.findFirstOrThrow({ where: { fullName: 'Trần Bảo An' } });
    const r = await parentAgent.post('/api/requests').send({
      studentId: student.id, subjectId: 'vat_ly', gradeLevelId: 'lop_9', goalTagIds: [], description: 'Cần gia sư Vật lý ôn thi học kỳ cho con.',
      mode: 'ONLINE', budgetMin: 100_000, budgetMax: 200_000, sessionsPerWeek: 1, sessionMinutes: 90, preferredSlots: [evening(6)],
    }).expect(201);
    await prisma.learningRequest.update({ where: { id: r.body.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    await jobs.runExpireAndEscalate();
    const help = await adminAgent.get('/api/admin/requests?filter=help').expect(200);
    expect(help.body.map((x: { id: string }) => x.id)).toContain(r.body.id);
    expect(await prisma.notification.count({ where: { type: 'admin.requests_need_help', userId: adminId } })).toBe(1);
  });

  it('quên mật khẩu: không gửi SMS cho số chưa đăng ký; đặt lại mật khẩu đăng xuất mọi thiết bị', async () => {
    otp.lastCodeForTest = null;
    await request(app.getHttpServer()).post('/api/auth/otp/send').send({ phone: '0911999999', purpose: 'RESET_PASSWORD' }).expect(200);
    expect(otp.lastCodeForTest).toBeNull();

    await request(app.getHttpServer()).post('/api/auth/otp/send').send({ phone: '0987000002', purpose: 'RESET_PASSWORD' }).expect(200);
    await request(app.getHttpServer()).post('/api/auth/reset-password').send({ phone: '0987000002', code: otp.lastCodeForTest, newPassword: 'MatKhauMoi@1' }).expect(200);
    await parentAgent.get('/api/engagements').expect(401);
    await parentAgent.post('/api/auth/login').send({ phone: '0987000002', password: 'MatKhauMoi@1' }).expect(200);
  });
});
