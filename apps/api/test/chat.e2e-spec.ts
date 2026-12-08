/**
 * Chat trên database thật: gửi ảnh, "đã xem", báo tin chưa đọc (đẩy về máy hoặc thông báo + email),
 * và chat hỗ trợ với Learnly.
 */
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.RATE_LIMIT_PER_MIN = '10000';
process.env.STORAGE_LOCAL_DIR = require('os').tmpdir() + '/learnly-test-storage';
process.env.SMTP_URL = '';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const vapid = require('web-push').generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;

const sendNotification = jest.fn();
jest.mock('web-push', () => ({ ...jest.requireActual('web-push'), sendNotification: (...a: unknown[]) => sendNotification(...a) }));

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma.service';
import { MessagingService } from '../src/modules/messaging/messaging.service';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('Chat', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let messaging: MessagingService;
  type Agent = ReturnType<typeof request.agent>;
  let tutor: Agent; let parent: Agent; let stranger: Agent; let admin: Agent;
  let tutorId: string; let parentId: string;
  let conversationId: string;

  async function user(phone: string, fullName: string, role: 'TUTOR' | 'PARENT' | 'ADMIN') {
    const u = await prisma.user.create({
      data: { phone: '+84' + phone.slice(1), fullName, passwordHash: await argon2.hash('MatKhau@123'), phoneVerifiedAt: new Date(), roles: { create: { role } } },
    });
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ phone, password: 'MatKhau@123' }).expect(200);
    return { id: u.id, agent };
  }
  const upload = async (agent: Agent) => (await agent.post('/api/files?purpose=CHAT').attach('file', PNG, 'anh.png').expect(201)).body.id as string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard).useValue({ canActivate: () => true })
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    messaging = app.get(MessagingService);
    const t = await user('0936300001', 'Phạm Thu Trang', 'TUTOR'); tutor = t.agent; tutorId = t.id;
    await prisma.tutorProfile.create({ data: { userId: tutorId, slug: 'pham-thu-trang-chat' } });
    const p = await user('0936300002', 'Đỗ Văn Hải', 'PARENT'); parent = p.agent; parentId = p.id;
    stranger = (await user('0936300003', 'Người Lạ', 'PARENT')).agent;
    admin = (await user('0936300009', 'Nhân Viên Hỗ Trợ', 'ADMIN')).agent;

    // Lớp gia sư mời → có cuộc trò chuyện giữa hai bên
    const inv = await tutor.post('/api/tutor/me/invites').send({
      studentName: 'Đỗ Minh Khôi', subjectId: 'toan', gradeLevelId: 'lop_7', mode: 'ONLINE', hourlyRate: 180_000, sessionMinutes: 90,
      schedule: [{ dayOfWeek: 3, startMinute: 19 * 60 }], startDate: new Date().toISOString().slice(0, 10),
    }).expect(201);
    await parent.post(`/api/invites/${inv.body.code}/accept`)
      .send({ student: { fullName: 'Đỗ Minh Khôi', relationship: 'PARENT', gradeLevelId: 'lop_7', consent: true } }).expect(201);
    const list = await parent.get('/api/conversations').expect(200);
    conversationId = list.body[0].id;
  });

  afterAll(async () => { await app.close(); });

  it('gửi ảnh: người trong cuộc xem được, người ngoài không; không dùng được tệp của người khác', async () => {
    const fileId = await upload(parent);
    await parent.post(`/api/conversations/${conversationId}/messages`).send({ body: '' }).expect(400);
    const other = await upload(stranger);
    await parent.post(`/api/conversations/${conversationId}/messages`).send({ fileIds: [other] }).expect(400);

    const r = await parent.post(`/api/conversations/${conversationId}/messages`).send({ fileIds: [fileId] }).expect(201);
    expect(r.body.message.attachments).toEqual([{ id: fileId, mimeType: 'image/png', url: `/api/files/${fileId}` }]);
    await tutor.get(`/api/files/${fileId}`).expect(200);
    await stranger.get(`/api/files/${fileId}`).expect(403);

    const msgs = await tutor.get(`/api/conversations/${conversationId}/messages`).expect(200);
    expect(msgs.body.at(-1).attachments[0].id).toBe(fileId);
    const conv = (await tutor.get('/api/conversations').expect(200)).body.find((c: { id: string }) => c.id === conversationId);
    expect(conv).toMatchObject({ lastMessage: '[Tệp đính kèm]', unread: expect.any(Number), context: expect.stringContaining('Lớp 7') });
  });

  it('"Đã xem": người gửi biết người kia đã đọc tới đâu', async () => {
    const sent = await parent.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Cô ơi tối nay con học được không ạ?' }).expect(201);
    const before = await parent.get(`/api/conversations/${conversationId}/read-state`).expect(200);
    expect(before.body.othersLastReadAt === null || new Date(before.body.othersLastReadAt) < new Date(sent.body.message.createdAt)).toBe(true);
    await tutor.post(`/api/conversations/${conversationId}/read`).expect(201);
    const after = await parent.get(`/api/conversations/${conversationId}/read-state`).expect(200);
    expect(new Date(after.body.othersLastReadAt).getTime()).toBeGreaterThanOrEqual(new Date(sent.body.message.createdAt).getTime());
    await stranger.get(`/api/conversations/${conversationId}/read-state`).expect(404);
  });

  it('tin chưa đọc: chưa bật thông báo đẩy → sau 30 phút có thông báo trong app (một lần)', async () => {
    await tutor.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Được ạ, 19h cô vào lớp nhé.' }).expect(201);
    const soon = new Date(Date.now() + 60_000);
    await messaging.notifyUnread(soon);
    expect(await prisma.notification.count({ where: { userId: parentId, type: 'message_unread' } })).toBe(0);
    const later = new Date(Date.now() + 31 * 60_000);
    await messaging.notifyUnread(later);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: parentId, type: 'message_unread' } });
    expect(n).toMatchObject({ title: 'Bạn có 1 tin nhắn chưa đọc từ Phạm Thu Trang', body: 'Được ạ, 19h cô vào lớp nhé.', link: `/tin-nhan?c=${conversationId}` });
    await messaging.notifyUnread(new Date(Date.now() + 40 * 60_000));
    expect(await prisma.notification.count({ where: { userId: parentId, type: 'message_unread' } })).toBe(1); // không báo trùng
    // Đọc rồi thì không còn gì để báo
    await parent.post(`/api/conversations/${conversationId}/read`).expect(201);
  });

  it('tin chưa đọc: đã bật thông báo đẩy → đẩy về máy sau ~20 giây, gộp theo cuộc trò chuyện', async () => {
    await tutor.post('/api/push/subscribe').send({ endpoint: 'https://fcm.googleapis.com/fcm/send/chat-tutor', keys: { p256dh: 'BOr'.padEnd(87, 'y'), auth: 'authsecret5678' } }).expect(201);
    await parent.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Dạ vâng ạ' }).expect(201);
    await parent.post(`/api/conversations/${conversationId}/messages`).send({ body: 'Cô gửi giúp em link học nhé' }).expect(201);
    sendNotification.mockClear();
    sendNotification.mockResolvedValue({ statusCode: 201 });
    await messaging.notifyUnread(new Date(Date.now() + 5_000)); // quá sớm: có thể người nhận đang mở app
    expect(sendNotification).not.toHaveBeenCalled();
    await messaging.notifyUnread(new Date(Date.now() + 25_000));
    const calls = sendNotification.mock.calls.filter(([target]) => target.endpoint.endsWith('chat-tutor'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0][1])).toEqual({
      title: 'Đỗ Văn Hải (2 tin mới)', body: 'Cô gửi giúp em link học nhé', url: `/tin-nhan?c=${conversationId}`, tag: `msg-${conversationId}`,
    });
    await messaging.notifyUnread(new Date(Date.now() + 30_000));
    expect(sendNotification.mock.calls.filter(([target]) => target.endpoint.endsWith('chat-tutor'))).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: tutorId, type: 'message_unread' } })).toBe(0);
  });

  it('chat hỗ trợ: mở một lần, admin được báo, trả lời bằng tên "Hỗ trợ Learnly"', async () => {
    const a = await parent.post('/api/conversations/support').expect(201);
    const b = await parent.post('/api/conversations/support').expect(201);
    expect(a.body.id).toBe(b.body.id);
    const supportId = a.body.id;

    const shot = await upload(parent);
    await parent.post(`/api/conversations/${supportId}/messages`).send({ body: 'Mình bị trừ tiền 2 lần cho cùng hóa đơn', fileIds: [shot] }).expect(201);
    await parent.post(`/api/conversations/${supportId}/messages`).send({ body: 'Mình gửi kèm ảnh chụp ạ' }).expect(201);
    const adminNotes = await prisma.notification.findMany({ where: { type: 'support_message', link: `/admin/ho-tro?c=${supportId}` } });
    const adminCount = await prisma.userRole.count({ where: { role: 'ADMIN' } });
    expect(adminNotes).toHaveLength(adminCount); // mỗi admin được báo một lần khi chuyển sang "chờ trả lời"
    expect(adminNotes[0].title).toBe('Đỗ Văn Hải cần hỗ trợ');

    await parent.get('/api/admin/support').expect(403);
    const inbox = await admin.get('/api/admin/support').expect(200);
    expect(inbox.body[0]).toMatchObject({ id: supportId, needsReply: true, user: { fullName: 'Đỗ Văn Hải' } });
    const thread = await admin.get(`/api/admin/support/${supportId}/messages`).expect(200);
    expect(thread.body.some((m: { attachments: { id: string }[] }) => m.attachments.some((f) => f.id === shot))).toBe(true);
    await admin.get(`/api/files/${shot}`).expect(200);

    await admin.post(`/api/admin/support/${supportId}/messages`).send({ body: 'Learnly đã kiểm tra, bạn chỉ bị tính 1 lần. Ngân hàng sẽ hoàn khoản tạm giữ.' }).expect(201);
    expect((await admin.get('/api/admin/support').expect(200)).body.find((c: { id: string }) => c.id === supportId).needsReply).toBe(false);
    expect(await prisma.notification.count({ where: { type: 'support_message', link: `/admin/ho-tro?c=${supportId}`, readAt: null } })).toBe(0);

    const mine = (await parent.get('/api/conversations').expect(200)).body.find((c: { id: string }) => c.id === supportId);
    expect(mine).toMatchObject({ kind: 'SUPPORT', unread: 1, other: { fullName: 'Hỗ trợ Learnly' } });
    const read = await parent.get(`/api/conversations/${supportId}/read-state`).expect(200);
    expect(read.body.othersLastReadAt).not.toBeNull();
    await stranger.get(`/api/conversations/${supportId}/messages`).expect(404);
    await stranger.get(`/api/files/${shot}`).expect(403);
  });
});
