/**
 * Công cụ quản lý lớp cho gia sư trên database thật: mời học sinh sẵn có, lịch tổng + iCal,
 * học phí tháng với VietQR, nộp/chấm bài tập về nhà, thông báo đẩy.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RATE_LIMIT_PER_MIN = '10000';
process.env.SMTP_URL = '';
// Khóa VAPID thật (tạo ngẫu nhiên) để bật Web Push; việc gửi tới dịch vụ push được giả lập bên dưới
// eslint-disable-next-line @typescript-eslint/no-require-imports
const vapid = require('web-push').generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;

const sendNotification = jest.fn();
jest.mock('web-push', () => ({ ...jest.requireActual('web-push'), sendNotification: (...a: unknown[]) => sendNotification(...a) }));

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { crc16 } from '@learnly/shared';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma.service';
import { currentPeriod, periodRange, previousPeriod, TuitionService } from '../src/modules/classroom/tuition.service';
import { PushService } from '../src/modules/notifications/push.service';
import { recomputeTutorStats } from '../src/modules/tutors/tutor-stats';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

describe('Công cụ quản lý lớp', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tutor: ReturnType<typeof request.agent>;
  let parent: ReturnType<typeof request.agent>;
  let stranger: ReturnType<typeof request.agent>;
  let tutorId: string;
  let parentId: string;
  let inviteCode: string;
  let engagementId: string;
  const prev = previousPeriod(currentPeriod());

  async function user(phone: string, fullName: string, role: 'TUTOR' | 'PARENT') {
    const u = await prisma.user.create({
      data: { phone: '+84' + phone.slice(1), fullName, passwordHash: await argon2.hash('MatKhau@123'), phoneVerifiedAt: new Date(), roles: { create: { role } } },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ phone, password: 'MatKhau@123' }).expect(200);
    return { u, agent };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    const t = await user('0934100001', 'Trần Thị Lan', 'TUTOR');
    tutor = t.agent; tutorId = t.u.id;
    // Gia sư mới đăng ký, hồ sơ chưa được duyệt vẫn dùng được công cụ quản lý lớp
    await prisma.tutorProfile.create({ data: { userId: tutorId, slug: 'tran-thi-lan-cr' } });
    const p = await user('0934100002', 'Hoàng Văn Nam', 'PARENT');
    parent = p.agent; parentId = p.u.id;
    stranger = (await user('0934100003', 'Người Ngoài', 'PARENT')).agent;
  });

  afterAll(async () => { await app.close(); });

  describe('Mời học sinh đang dạy', () => {
    const invite = {
      studentName: 'Hoàng Gia Bảo', subjectId: 'toan', gradeLevelId: 'lop_9', mode: 'OFFLINE', hourlyRate: 200_000, sessionMinutes: 90,
      schedule: [{ dayOfWeek: 2, startMinute: 18 * 60 }, { dayOfWeek: 5, startMinute: 18 * 60 }], startDate: new Date().toISOString().slice(0, 10),
      locationNote: 'Nhà riêng, ngõ 12 Trần Phú', message: 'Chào anh, em gửi link để theo dõi việc học của Bảo nhé.',
    };

    it('kiểm tra dữ liệu và chỉ gia sư được tạo', async () => {
      await parent.post('/api/tutor/me/invites').send(invite).expect(403);
      await tutor.post('/api/tutor/me/invites').send({ ...invite, schedule: [{ dayOfWeek: 2, startMinute: 600 }, { dayOfWeek: 2, startMinute: 900 }] }).expect(400);
      await tutor.post('/api/tutor/me/invites').send({ ...invite, hourlyRate: 10_000 }).expect(400);
    });

    it('tạo lời mời, xem trước công khai chỉ lộ tên gọi', async () => {
      const r = await tutor.post('/api/tutor/me/invites').send(invite).expect(201);
      expect(r.body.url).toMatch(/\/moi\/[A-Z2-9]{10}$/);
      inviteCode = r.body.code;
      const pub = await request(app.getHttpServer()).get(`/api/invites/${inviteCode.toLowerCase()}`).expect(200);
      expect(pub.body).toMatchObject({ status: 'PENDING', studentGivenName: 'Bảo', subjectName: expect.any(String), feePerSession: 300_000, scheduleText: 'T3, T6 · 18:00' });
      expect(JSON.stringify(pub.body)).not.toContain('Hoàng Gia');
      expect(pub.body.tutor.slug).toBeNull(); // hồ sơ chưa duyệt: không dẫn tới trang công khai
      const mine = await tutor.get('/api/tutor/me/invites').expect(200);
      expect(mine.body[0]).toMatchObject({ code: inviteCode, status: 'PENDING' });
    });

    it('gia sư không tự chấp nhận; phụ huynh chấp nhận thì lớp được tạo ngay', async () => {
      await tutor.post(`/api/invites/${inviteCode}/accept`).send({ student: { fullName: 'X Y', relationship: 'PARENT', gradeLevelId: 'lop_9', consent: true } }).expect(400);
      await parent.post(`/api/invites/${inviteCode}/accept`).send({}).expect(400);
      const r = await parent.post(`/api/invites/${inviteCode}/accept`)
        .send({ student: { fullName: 'Hoàng Gia Bảo', relationship: 'PARENT', gradeLevelId: 'lop_9', consent: true } }).expect(201);
      engagementId = r.body.engagementId;
      const e = await prisma.engagement.findUniqueOrThrow({ where: { id: engagementId }, include: { sessions: true, schedules: true, conversation: true, orders: true } });
      expect(e).toMatchObject({ origin: 'TUTOR_OWN', status: 'ACTIVE', requestId: null, payerUserId: parentId, hourlyRate: 200_000 });
      expect(e.schedules).toHaveLength(2);
      expect(e.sessions.length).toBeGreaterThanOrEqual(6);
      expect(e.conversation).not.toBeNull();
      expect(e.orders).toHaveLength(0); // lớp tự mời không thu phí kết nối
      expect(await prisma.notification.count({ where: { userId: tutorId, type: 'invite.accepted' } })).toBe(1);
      // Lời mời chỉ dùng một lần
      await stranger.post(`/api/invites/${inviteCode}/accept`).send({ student: { fullName: 'A B', relationship: 'PARENT', gradeLevelId: 'lop_9', consent: true } }).expect(400);
    });

    it('trang lớp hiển thị địa điểm ghi chú; không cho đánh giá công khai, không cộng vào số liệu hồ sơ', async () => {
      const d = await parent.get(`/api/engagements/${engagementId}`).expect(200);
      expect(d.body).toMatchObject({ origin: 'TUTOR_OWN', canReview: false, requestDescription: null, location: { addressDetail: 'Nhà riêng, ngõ 12 Trần Phú' } });
      const s = await prisma.lessonSession.findFirstOrThrow({ where: { engagementId }, orderBy: { startsAt: 'asc' } });
      await prisma.lessonSession.update({ where: { id: s.id }, data: { status: 'CANCELLED', cancelledById: parentId } });
      await parent.post(`/api/engagements/${engagementId}/review`).send({ rating: 5, criteria: { expertise: 5, punctuality: 5, communication: 5 }, comment: 'Cô dạy rất hay và tận tâm' }).expect(400);
    });
  });

  describe('Lịch tổng và link iCal', () => {
    it('xem lịch theo khoảng thời gian, giới hạn 62 ngày', async () => {
      const from = new Date().toISOString();
      const to = new Date(Date.now() + 21 * 86400_000).toISOString();
      const r = await tutor.get(`/api/calendar/sessions?from=${from}&to=${to}`).expect(200);
      expect(r.body.length).toBeGreaterThanOrEqual(5);
      expect(r.body[0]).toMatchObject({ engagementId, role: 'tutor', studentName: 'Hoàng Gia Bảo' });
      const pr = await parent.get(`/api/calendar/sessions?from=${from}&to=${to}`).expect(200);
      expect(pr.body[0].role).toBe('parent');
      expect((await stranger.get(`/api/calendar/sessions?from=${from}&to=${to}`).expect(200)).body).toHaveLength(0);
      await tutor.get(`/api/calendar/sessions?from=${from}&to=${new Date(Date.now() + 90 * 86400_000).toISOString()}`).expect(400);
    });

    it('link iCal: tạo, đọc không cần đăng nhập, đổi link thì link cũ hết hiệu lực', async () => {
      expect((await tutor.get('/api/calendar/feed').expect(200)).body.url).toBeNull();
      const { url } = (await tutor.post('/api/calendar/feed/rotate').expect(201)).body;
      const path = new URL(url).pathname;
      const ics = await request(app.getHttpServer()).get(path).expect(200);
      expect(ics.headers['content-type']).toContain('text/calendar');
      expect(ics.text).toMatch(/^BEGIN:VCALENDAR\r\n/);
      expect(ics.text).toContain('SUMMARY:Dạy');
      expect(ics.text).toContain('LOCATION:Nhà riêng\\, ngõ 12 Trần Phú');
      expect(ics.text).toContain('STATUS:CANCELLED');
      expect(ics.text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
      await tutor.post('/api/calendar/feed/rotate').expect(201);
      await request(app.getHttpServer()).get(path).expect(404);
    });
  });

  describe('Học phí tháng và VietQR', () => {
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      const { from } = periodRange(prev);
      const at = (day: number) => new Date(from.getTime() + day * 86400_000 + 11 * 3600_000);
      const mk = async (key: string, day: number, data: object) => {
        const startsAt = at(day);
        const s = await prisma.lessonSession.create({ data: { engagementId, tutorId, startsAt, endsAt: new Date(startsAt.getTime() + 90 * 60_000), ...data } });
        ids[key] = s.id;
      };
      await mk('done1', 1, { status: 'COMPLETED', completedAt: new Date(), tutorSummary: 'Ôn tập', homework: 'Làm bài 1–5 trang 40' });
      await mk('done2', 4, { status: 'COMPLETED', completedAt: new Date(), tutorSummary: 'Hệ thức Vi-ét' });
      await mk('noshow', 8, { status: 'NO_SHOW_STUDENT' });
      await mk('lateParent', 11, { status: 'CANCELLED', isLateCancel: true, cancelledById: parentId });
      await mk('tutorCancel', 15, { status: 'CANCELLED', isLateCancel: true, cancelledById: tutorId });
      await mk('trial', 18, { status: 'COMPLETED', isTrial: true });
    });

    it('bản nháp tổng hợp đúng buổi cần tính tiền', async () => {
      const d = await tutor.get(`/api/engagements/${engagementId}/invoices/draft?period=${prev}`).expect(200);
      expect(d.body.items.map((i: { sessionId: string; reason: string; suggested: boolean; amount: number }) => [i.sessionId, i.reason, i.suggested, i.amount])).toEqual([
        [ids.done1, 'COMPLETED', true, 300_000], [ids.done2, 'COMPLETED', true, 300_000],
        [ids.noshow, 'NO_SHOW_STUDENT', true, 300_000], [ids.lateParent, 'LATE_CANCEL', false, 300_000],
      ]);
      expect(d.body.bank).toBeNull();
      // Buổi đã dạy ở lớp tự mời không cộng vào số liệu công khai của hồ sơ
      await prisma.$transaction((tx) => recomputeTutorStats(tx, tutorId));
      expect(await prisma.tutorProfile.findUniqueOrThrow({ where: { userId: tutorId } })).toMatchObject({ completedSessions: 0, activeEngagements: 0 });
      await parent.get(`/api/engagements/${engagementId}/invoices/draft?period=${prev}`).expect(403);
      await tutor.get(`/api/engagements/${engagementId}/invoices/draft?period=2020-01`).expect(400);
    });

    it('bắt buộc có tài khoản nhận tiền; lý do điều chỉnh; tổng > 0', async () => {
      const body = { period: prev, sessionIds: [ids.done1, ids.done2, ids.noshow], adjustment: 0 };
      await tutor.post(`/api/engagements/${engagementId}/invoices`).send(body).expect(400);
      await tutor.put('/api/tutor/me/bank').send({ bankBin: '999999', bankAccountNo: '123', bankAccountName: 'A' }).expect(400);
      const b = await tutor.put('/api/tutor/me/bank').send({ bankBin: '970436', bankAccountNo: '0011001234567', bankAccountName: 'Trần Thị Lan' }).expect(200);
      expect(b.body).toMatchObject({ bankName: 'Vietcombank', bankAccountName: 'TRAN THI LAN' });
      await tutor.post(`/api/engagements/${engagementId}/invoices`).send({ ...body, adjustment: -50_000 }).expect(400);
      await tutor.post(`/api/engagements/${engagementId}/invoices`).send({ ...body, sessionIds: [ids.tutorCancel] }).expect(400);
      await tutor.post(`/api/engagements/${engagementId}/invoices`).send({ period: prev, sessionIds: [], adjustment: 0 }).expect(400);
    });

    let invoiceId: string;
    it('lập hóa đơn: phụ huynh nhận thông báo và mã VietQR hợp lệ', async () => {
      const r = await tutor.post(`/api/engagements/${engagementId}/invoices`)
        .send({ period: prev, sessionIds: [ids.done1, ids.done2, ids.noshow], adjustment: -50_000, adjustmentNote: 'Giảm tiền tài liệu', note: 'Cảm ơn anh chị' }).expect(201);
      invoiceId = r.body.id;
      expect(r.body).toMatchObject({ status: 'SENT', sessionsAmount: 900_000, total: 850_000, canConfirm: true, canMarkPaid: false });
      const qr: string = r.body.qr;
      expect(qr).toContain('0006970436' + '0113' + '0011001234567');
      expect(qr).toContain('5406850000');
      expect(qr.slice(-4)).toBe(crc16(qr.slice(0, -4)));
      expect(r.body.transferNote).toMatch(/^HP\d+ BAO T\d+ \d{4}$/);
      expect(await prisma.notification.count({ where: { userId: parentId, type: 'tuition.invoice_sent' } })).toBe(1);
      // Buổi đã nằm trong hóa đơn không được tính lần nữa
      await tutor.post(`/api/engagements/${engagementId}/invoices`).send({ period: prev, sessionIds: [ids.done1] }).expect(400);
      const d = await tutor.get(`/api/engagements/${engagementId}/invoices/draft?period=${prev}`).expect(200);
      expect(d.body.items.map((i: { sessionId: string }) => i.sessionId)).toEqual([ids.lateParent]);
    });

    it('phụ huynh báo đã chuyển → gia sư xác nhận; người ngoài không xem được', async () => {
      await stranger.get(`/api/engagements/${engagementId}/invoices`).expect(404);
      const list = await parent.get(`/api/engagements/${engagementId}/invoices`).expect(200);
      expect(list.body[0]).toMatchObject({ id: invoiceId, canMarkPaid: true, canConfirm: false, bank: { name: 'Vietcombank', accountName: 'TRAN THI LAN' } });
      await tutor.post(`/api/invoices/${invoiceId}/mark-paid`).expect(403);
      await parent.post(`/api/invoices/${invoiceId}/mark-paid`).expect(201);
      await parent.post(`/api/invoices/${invoiceId}/mark-paid`).expect(400);
      expect(await prisma.notification.count({ where: { userId: tutorId, type: 'tuition.parent_marked_paid' } })).toBe(1);
      const ov = await tutor.get('/api/tutor/me/tuition').expect(200);
      expect(ov.body).toMatchObject({ outstanding: 850_000, open: [{ id: invoiceId, status: 'PARENT_MARKED_PAID' }] });
      await tutor.post(`/api/invoices/${invoiceId}/confirm`).expect(201);
      await tutor.post(`/api/invoices/${invoiceId}/void`).expect(400);
      const paid = await parent.get(`/api/engagements/${engagementId}/invoices`).expect(200);
      expect(paid.body[0]).toMatchObject({ status: 'PAID', qr: null });
      expect((await tutor.get('/api/tutor/me/tuition').expect(200)).body).toMatchObject({ outstanding: 0, receivedThisMonth: 850_000 });
    });

    it('job: nhắc hóa đơn quá hạn một lần; đầu tháng nhắc gia sư lập hóa đơn', async () => {
      const r = await tutor.post(`/api/engagements/${engagementId}/invoices`).send({ period: prev, sessionIds: [ids.lateParent], dueInDays: 1 }).expect(201);
      await prisma.tuitionInvoice.update({ where: { id: r.body.id }, data: { dueAt: new Date(Date.now() - 3600_000) } });
      const tuition = app.get(TuitionService);
      await tuition.runReminders();
      await tuition.runReminders();
      expect(await prisma.notification.count({ where: { userId: parentId, type: 'tuition.overdue' } })).toBe(1);
      // Đầu tháng: hủy hóa đơn vừa tạo để còn buổi chưa tính, rồi chạy job như vào ngày 2
      await tutor.post(`/api/invoices/${r.body.id}/void`).expect(201);
      await prisma.lessonSession.update({ where: { id: ids.lateParent }, data: { status: 'COMPLETED', isLateCancel: false } });
      const { to } = periodRange(prev);
      const day2 = new Date(to.getTime() + 36 * 3600_000);
      await tuition.runReminders(day2);
      await tuition.runReminders(day2);
      const n = await prisma.notification.findMany({ where: { userId: tutorId, type: 'tuition.reminder_create' } });
      expect(n).toHaveLength(1);
      expect(n[0].link).toBe(`/gia-su-panel/hoc-phi?ky=${prev}`);
    });
  });

  describe('Chống lừa đảo', () => {
    it('đối chiếu tên tài khoản nhận tiền với CCCD đã xác minh', async () => {
      // Chưa xác minh CCCD: phụ huynh thấy cảnh báo
      let list = await parent.get(`/api/engagements/${engagementId}/invoices`).expect(200);
      expect(list.body[0].payee).toEqual({ identityVerified: false, nameMatches: false });
      await prisma.tutorProfile.update({ where: { userId: tutorId }, data: { verifiedBadges: ['IDENTITY'] } });
      list = await parent.get(`/api/engagements/${engagementId}/invoices`).expect(200);
      expect(list.body[0].payee).toEqual({ identityVerified: true, nameMatches: true }); // TRAN THI LAN ↔ Trần Thị Lan
      expect((await tutor.get('/api/tutor/me/bank').expect(200)).body).toMatchObject({ identityVerified: true, nameMatches: true });
      // Đổi sang tài khoản người khác: hóa đơn mới bị cảnh báo, hóa đơn cũ giữ kết quả theo tài khoản cũ
      const other = await tutor.put('/api/tutor/me/bank').send({ bankBin: '970422', bankAccountNo: '99998888', bankAccountName: 'Lê Văn Khác' }).expect(200);
      expect(other.body).toMatchObject({ identityVerified: true, nameMatches: false });
      await tutor.put('/api/tutor/me/bank').send({ bankBin: '970436', bankAccountNo: '0011001234567', bankAccountName: 'Trần Thị Lan' }).expect(200);
    });

    it('không tự đổi họ tên sau khi CCCD đã xác minh', async () => {
      await tutor.patch('/api/auth/me').send({ fullName: 'Lê Văn Khác' }).expect(400);
      await tutor.patch('/api/auth/me').send({ fullName: 'Trần Thị Lan' }).expect(200);
    });

    it('phụ huynh báo hóa đơn nghi lừa đảo → khiếu nại thanh toán cho admin', async () => {
      const list = await parent.get(`/api/engagements/${engagementId}/invoices`).expect(200);
      const inv = list.body.find((i: { status: string }) => i.status === 'PAID');
      expect(inv.canReport).toBe(true);
      await tutor.post(`/api/invoices/${inv.id}/report`).send({ reason: 'Không đúng' }).expect(403);
      await parent.post(`/api/invoices/${inv.id}/report`).send({ reason: 'Hóa đơn tính cả buổi con nghỉ ốm đã báo trước' }).expect(201);
      const d = await prisma.dispute.findFirstOrThrow({ where: { engagementId, type: 'PAYMENT' } });
      expect(d.description).toContain(`HP${inv.number}`);
      expect(d.description).toContain('0011001234567');
      expect(d.description).toContain('nghỉ ốm');
    });

    it('tin nhắn đề nghị đặt cọc / trả trước bị gắn cờ cảnh báo', async () => {
      const conv = await prisma.conversation.findUniqueOrThrow({ where: { engagementId } });
      const r = await tutor.post(`/api/conversations/${conv.id}/messages`).send({ body: 'Anh chị chuyển khoản trước 3 tháng giúp em, em giảm 10% nhé' }).expect(201);
      expect(r.body.message.flags).toContain('prepayment_request');
      expect(r.body.warning).toContain('không yêu cầu đặt cọc');
      const ok = await tutor.post(`/api/conversations/${conv.id}/messages`).send({ body: 'Buổi trước con làm bài rất tốt' }).expect(201);
      expect(ok.body.message.flags).toEqual([]);
    });

    it('hồ sơ công khai: tài khoản nhận tiền đã đối chiếu CCCD; số gia đình đã thanh toán chỉ tính lớp qua Learnly', async () => {
      await prisma.tutorProfile.update({ where: { userId: tutorId }, data: { status: 'APPROVED' } });
      const p = await request(app.getHttpServer()).get('/api/tutors/by-slug/tran-thi-lan-cr').expect(200);
      expect(p.body).toMatchObject({ payeeVerified: true, paidFamilies: 0 });
    });
  });

  describe('Bài tập về nhà', () => {
    let fileId: string;
    let subId: string;

    it('phụ huynh nộp ảnh bài làm cho buổi có giao bài', async () => {
      const a = await parent.get(`/api/engagements/${engagementId}/homework/assignable`).expect(200);
      expect(a.body.sessions[0].homework).toBe('Làm bài 1–5 trang 40');
      const up = await parent.post('/api/files?purpose=HOMEWORK').attach('file', PNG, 'bai-lam.png').expect(201);
      fileId = up.body.id;
      // File của người khác không được dùng
      const other = await stranger.post('/api/files?purpose=HOMEWORK').attach('file', PNG, 'x.png').expect(201);
      await parent.post(`/api/engagements/${engagementId}/homework`).send({ fileIds: [other.body.id] }).expect(400);
      await tutor.post(`/api/engagements/${engagementId}/homework`).send({ fileIds: [fileId] }).expect(403);
      const r = await parent.post(`/api/engagements/${engagementId}/homework`).send({ sessionId: a.body.sessions[0].id, note: 'Con làm xong, câu 5 chưa chắc', fileIds: [fileId] }).expect(201);
      subId = r.body.id;
      expect(await prisma.notification.count({ where: { userId: tutorId, type: 'homework.submitted' } })).toBe(1);
    });

    it('gia sư xem được ảnh; người ngoài không', async () => {
      await tutor.get(`/api/files/${fileId}`).expect(200);
      await stranger.get(`/api/files/${fileId}`).expect(403);
      const l = await tutor.get(`/api/engagements/${engagementId}/homework`).expect(200);
      expect(l.body[0]).toMatchObject({ id: subId, status: 'SUBMITTED', session: { homework: 'Làm bài 1–5 trang 40' }, files: [{ id: fileId }] });
    });

    it('gia sư chấm; phụ huynh nhận điểm và nhận xét', async () => {
      await parent.post(`/api/homework/${subId}/review`).send({ feedback: 'Tốt', score: 9 }).expect(403);
      await tutor.post(`/api/homework/${subId}/review`).send({ feedback: 'Câu 5 sai dấu ở bước 2, các câu khác đúng.', score: 8 }).expect(201);
      const n = await prisma.notification.findFirstOrThrow({ where: { userId: parentId, type: 'homework.reviewed' } });
      expect(n.title).toContain('8/10');
      expect((await parent.get(`/api/engagements/${engagementId}/homework`).expect(200)).body[0]).toMatchObject({ status: 'REVIEWED', score: 8 });
    });
  });

  describe('Thông báo đẩy', () => {
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: 'BOr'.padEnd(87, 'x'), auth: 'authsecret1234' } };

    it('đăng ký thiết bị và gửi thông báo mới, xóa thiết bị đã hủy', async () => {
      expect((await request(app.getHttpServer()).get('/api/push/config').expect(200)).body).toMatchObject({ enabled: true, publicKey: vapid.publicKey });
      await parent.post('/api/push/subscribe').send({ endpoint: 'not-a-url', keys: sub.keys }).expect(400);
      await parent.post('/api/push/subscribe').send(sub).expect(201);
      await parent.post('/api/push/subscribe').send(sub).expect(201);
      expect((await parent.get('/api/push/status').expect(200)).body.devices).toBe(1);

      const push = app.get(PushService);
      await prisma.notification.updateMany({ where: { pushedAt: null }, data: { pushedAt: new Date() } });
      await prisma.notification.create({ data: { userId: parentId, type: 'test', title: 'Nhắc lịch học ngày mai', body: 'Toán lúc 18:00', link: `/lop-hoc/${engagementId}` } });
      sendNotification.mockResolvedValueOnce({ statusCode: 201 });
      await push.sendPending();
      expect(sendNotification).toHaveBeenCalledTimes(1);
      const [target, payload] = sendNotification.mock.calls[0];
      expect(target.endpoint).toBe(sub.endpoint);
      expect(JSON.parse(payload)).toMatchObject({ title: 'Nhắc lịch học ngày mai', url: `/lop-hoc/${engagementId}` });
      await push.sendPending();
      expect(sendNotification).toHaveBeenCalledTimes(1); // không gửi trùng

      await prisma.notification.create({ data: { userId: parentId, type: 'test', title: 'B', body: 'B' } });
      sendNotification.mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 }));
      await push.sendPending();
      expect(await prisma.pushSubscription.count({ where: { userId: parentId } })).toBe(0);
    });
  });
});
