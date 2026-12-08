/**
 * Dữ liệu demo để tự tay thử ứng dụng trên máy dev. CHỈ dùng cho dev, không chạy trên production.
 *
 *   pnpm --filter @learnly/api db:seed:demo      (API dev phải đang chạy, mặc định http://localhost:4000)
 *
 * Tạo qua chính API (đủ kiểm tra nghiệp vụ như người dùng thật), chỉ dùng Prisma cho những gì API không cho làm
 * bằng tay: tạo tài khoản đã xác minh SĐT (bỏ qua OTP) và chèn các buổi học đã diễn ra trong quá khứ.
 * Chạy lại an toàn: nếu tài khoản demo đã có thì chỉ in thông tin đăng nhập.
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { deflateSync } from 'zlib';

const API = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '') + '/api';
const PASSWORD = 'Demo@1234';
const ADMIN_PHONE = process.env.ADMIN_PHONE ?? '0900000001';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'Admin@12345';
const WEB = process.env.WEB_URL ?? 'http://localhost:3100';

const TUTOR = { phone: '0911000111', fullName: 'Nguyễn Thị Lan' };
const PARENT_TRIAL = { phone: '0922000222', fullName: 'Trần Văn Minh' };
const PARENT_CLASS = { phone: '0933000333', fullName: 'Hoàng Văn Nam' };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const prisma = new PrismaClient();

/** Ảnh đại diện minh họa (hình người cách điệu) — tự vẽ để không cần file ảnh hay thư viện. */
function avatarPng(size = 192, bg = [204, 251, 241], fg = [15, 118, 110]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const head = (u - 0.5) ** 2 + (v - 0.4) ** 2 < 0.165 ** 2;
      const body = ((u - 0.5) / 0.32) ** 2 + ((v - 0.98) / 0.36) ** 2 < 1;
      const c = head || body ? fg : bg;
      raw.set(c, y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const e164 = (p: string) => '+84' + p.slice(1);

/** Phiên đăng nhập HTTP giữ cookie như trình duyệt. */
class Agent {
  private cookie = '';
  constructor(readonly label: string) {}
  async call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const isForm = body instanceof FormData;
    const res = await fetch(API + path, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) this.cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    if (!res.ok) throw new Error(`[${this.label}] ${method} ${path} → ${res.status}: ${text}`);
    return text ? JSON.parse(text) : (undefined as T);
  }
  login(phone: string, password = PASSWORD) { return this.call('POST', '/auth/login', { phone, password }); }
  async upload(purpose: string, name: string, data: Buffer = PNG): Promise<string> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)], { type: 'image/png' }), name);
    return (await this.call<{ id: string }>('POST', `/files?purpose=${purpose}`, form)).id;
  }
}

async function createUser(u: { phone: string; fullName: string }, role: 'TUTOR' | 'PARENT') {
  return prisma.user.create({
    data: {
      phone: e164(u.phone), fullName: u.fullName, passwordHash: await argon2.hash(PASSWORD),
      phoneVerifiedAt: new Date(), termsAcceptedAt: new Date(), roles: { create: { role } },
    },
  });
}

/** Giờ Việt Nam (UTC+7) của một ngày yyyy-mm-dd. */
const vnTime = (date: string, hh: number, mm = 0) => new Date(`${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+07:00`);
const isoDay = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const currentPeriod = () => isoDay(new Date()).slice(0, 7);
const previousPeriod = (p: string) => { const [y, m] = p.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };

function printAccounts(inviteCode?: string) {
  console.log(`
Dữ liệu demo đã sẵn sàng. Mở ${WEB} và đăng nhập (mật khẩu chung: ${PASSWORD})

  Gia sư           ${TUTOR.phone}  ${TUTOR.fullName} — hồ sơ đã duyệt, có lớp đang dạy, hóa đơn, bài tập chờ chấm
  Phụ huynh (1)    ${PARENT_TRIAL.phone}  ${PARENT_TRIAL.fullName} — vừa đặt học thử qua Learnly
  Phụ huynh (2)    ${PARENT_CLASS.phone}  ${PARENT_CLASS.fullName} — lớp do gia sư mời, có hóa đơn học phí chờ chuyển khoản
  Admin            ${ADMIN_PHONE}  (mật khẩu admin của bạn)
${inviteCode ? `\n  Link mời chưa ai nhận (thử luồng phụ huynh mới): ${WEB}/moi/${inviteCode}\n` : ''}
  OTP ở môi trường dev không gửi SMS mà in ra log của API (dòng [DEV SMS]).`);
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy dữ liệu demo trên production.');
  await fetch(API + '/catalog').catch(() => { throw new Error(`Không kết nối được API tại ${API}. Hãy chạy "pnpm dev" trước.`); });

  const existing = await prisma.user.findUnique({ where: { phone: e164(TUTOR.phone) } });
  if (existing) {
    const invite = await prisma.classInvite.findFirst({ where: { tutorId: existing.id, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    console.log('Tài khoản demo đã có từ lần chạy trước — không tạo lại.');
    printAccounts(invite?.code);
    return;
  }

  // ---- Gia sư: hồ sơ đầy đủ, giấy tờ, gửi duyệt ----
  console.log('• Tạo gia sư và hồ sơ…');
  const tutorUser = await createUser(TUTOR, 'TUTOR');
  await prisma.tutorProfile.create({ data: { userId: tutorUser.id, slug: `nguyen-thi-lan-${tutorUser.id.slice(0, 6)}` } });
  const tutor = new Agent('gia sư');
  await tutor.login(TUTOR.phone);
  await tutor.call('PATCH', '/auth/me', { avatarFileId: await tutor.upload('AVATAR', 'avatar.png', avatarPng()) });
  await tutor.call('PUT', '/tutor/me', {
    headline: 'Gia sư Toán THCS – ôn thi vào 10, giúp mất gốc lấy lại căn bản',
    bio: 'Sinh viên năm 3 ĐH Sư phạm Hà Nội, 3 năm kèm Toán lớp 8–9. Mình dạy chậm mà chắc: kiểm tra đầu vào, lấp lỗ hổng trước rồi mới luyện đề. Nhiều bạn từ 5 điểm lên 8+ và đỗ lớp 10 công lập.',
    tutorType: 'UNIVERSITY_STUDENT', educationSummary: 'SV năm 3 ĐH Sư phạm Hà Nội – Sư phạm Toán',
    yearsExperience: 3, teachesOnline: true, teachesOffline: true, hourlyRate: 200_000, provinceCode: 1, isAcceptingStudents: true,
  });
  await tutor.call('PUT', '/tutor/me/subjects', { items: [{ subjectId: 'toan', gradeLevelIds: ['lop_8', 'lop_9'] }], goalTagIds: ['on_thi_vao_10', 'mat_goc'] });
  await tutor.call('PUT', '/tutor/me/availability', {
    slots: [1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, startMinute: 17 * 60 + 30, endMinute: 21 * 60 + 30 }))
      .concat([0, 6].map((d) => ({ dayOfWeek: d, startMinute: 8 * 60, endMinute: 11 * 60 + 30 }))),
  });
  await tutor.call('PUT', '/tutor/me/areas', { wardCodes: [4, 8] });
  await tutor.call('POST', '/tutor/me/credentials', { type: 'IDENTITY', title: 'CCCD', fileIds: [await tutor.upload('CREDENTIAL', 'cccd.png')] });
  await tutor.call('POST', '/tutor/me/credentials', { type: 'STUDENT_CARD', title: 'Thẻ sinh viên ĐHSP HN', issuer: 'ĐHSP Hà Nội', fileIds: [await tutor.upload('CREDENTIAL', 'the-sv.png')] });
  await tutor.call('POST', '/tutor/me/submit');

  // ---- Admin xác minh giấy tờ và duyệt ----
  console.log('• Admin duyệt hồ sơ…');
  const admin = new Agent('admin');
  try { await admin.login(ADMIN_PHONE, ADMIN_PASSWORD); } catch {
    throw new Error(`Không đăng nhập được admin ${ADMIN_PHONE}. Chạy lại với ADMIN_PHONE=… ADMIN_PASSWORD=… đúng tài khoản admin dev của bạn.`);
  }
  const detail = await admin.call('GET', `/admin/tutors/${tutorUser.id}`);
  for (const c of detail.credentials) await admin.call('POST', `/admin/credentials/${c.id}/review`, { verdict: 'VERIFIED' });
  await admin.call('POST', `/admin/tutors/${tutorUser.id}/approve`);
  // Tên chủ tài khoản khớp tên trên CCCD đã xác minh → phụ huynh thấy "đã đối chiếu"
  await tutor.call('PUT', '/tutor/me/bank', { bankBin: '970436', bankAccountNo: '0011001234567', bankAccountName: 'NGUYEN THI LAN' });

  // ---- Lớp do gia sư tự mời (đang học), có lịch sử buổi học và hóa đơn ----
  console.log('• Lớp gia sư tự mời, buổi học đã qua, hóa đơn, bài tập…');
  const parentClassUser = await createUser(PARENT_CLASS, 'PARENT');
  const parentClass = new Agent('phụ huynh 2');
  await parentClass.login(PARENT_CLASS.phone);
  const today = isoDay(new Date());
  const startDate = isoDay(new Date(Date.now() - 45 * 86400_000));
  const inv = await tutor.call('POST', '/tutor/me/invites', {
    studentName: 'Hoàng Gia Bảo', subjectId: 'toan', gradeLevelId: 'lop_9', mode: 'OFFLINE', hourlyRate: 200_000, sessionMinutes: 90,
    schedule: [{ dayOfWeek: 2, startMinute: 18 * 60 }, { dayOfWeek: 5, startMinute: 18 * 60 }], startDate,
    locationNote: 'Nhà riêng, ngõ 12 Trần Phú', message: 'Chào anh, em gửi link để anh theo dõi lịch học, nhận xét và học phí của Bảo nhé.',
  });
  const accepted = await parentClass.call('POST', `/invites/${inv.code}/accept`, {
    student: { fullName: 'Hoàng Gia Bảo', relationship: 'PARENT', gradeLevelId: 'lop_9', consent: true },
  });
  const engagementId: string = accepted.engagementId;

  // Buổi học đã diễn ra (API chỉ sinh buổi tương lai): T3 & T6 lúc 18:00 từ ngày bắt đầu đến hôm qua
  const topics = ['Căn bậc hai và hằng đẳng thức', 'Rút gọn biểu thức chứa căn', 'Hàm số bậc nhất', 'Hệ phương trình bậc nhất hai ẩn',
    'Giải bài toán bằng cách lập hệ', 'Hệ thức lượng trong tam giác vuông', 'Phương trình bậc hai', 'Hệ thức Vi-ét', 'Góc nội tiếp', 'Tứ giác nội tiếp',
    'Luyện đề tổng hợp', 'Ôn tập chương'];
  let n = 0;
  const pastSessions: { id: string; date: string }[] = [];
  for (let d = startDate; d < today; d = isoDay(new Date(vnTime(d, 12).getTime() + 86400_000))) {
    const dow = vnTime(d, 12).getUTCDay();
    if (dow !== 2 && dow !== 5) continue;
    const startsAt = vnTime(d, 18);
    const endsAt = new Date(startsAt.getTime() + 90 * 60_000);
    const daysAgo = (Date.now() - startsAt.getTime()) / 86400_000;
    const topic = topics[n % topics.length];
    n++;
    let data: object;
    if (daysAgo < 2) data = {}; // buổi gần nhất chưa ghi nhận → gia sư thấy mục "Cần ghi nhận"
    else if (n === 5) data = { status: 'NO_SHOW_STUDENT', completedAt: endsAt };
    else if (n === 8) data = { status: 'CANCELLED', cancelledById: parentClassUser.id, cancelReason: 'Con bị sốt, xin nghỉ buổi này', cancelledAt: new Date(startsAt.getTime() - 3 * 3600_000), isLateCancel: true };
    else data = {
      status: 'COMPLETED', completedAt: endsAt, autoConfirmedAt: new Date(endsAt.getTime() + 2 * 86400_000),
      tutorSummary: `Học ${topic.toLowerCase()}. Bảo nắm được lý thuyết, làm đúng 4/5 bài cơ bản; còn nhầm dấu khi biến đổi.`,
      topicsCovered: [topic], homework: 'Làm bài 1–6 trong phiếu, chụp ảnh nộp trên Learnly.', studentEngagement: 4,
    };
    const s = await prisma.lessonSession.create({ data: { engagementId, tutorId: tutorUser.id, startsAt, endsAt, ...data } });
    pastSessions.push({ id: s.id, date: d });
  }

  // Hóa đơn tháng trước, gửi phụ huynh (chưa trả) — dùng đúng các buổi hệ thống gợi ý tính tiền
  const prev = previousPeriod(currentPeriod());
  const draft = await tutor.call('GET', `/engagements/${engagementId}/invoices/draft?period=${prev}`);
  const sessionIds = draft.items.filter((i: { suggested: boolean }) => i.suggested).map((i: { sessionId: string }) => i.sessionId);
  if (sessionIds.length) await tutor.call('POST', `/engagements/${engagementId}/invoices`, { period: prev, sessionIds, adjustment: 0, note: 'Cảm ơn anh đã đồng hành cùng Bảo.' });

  // Bài tập phụ huynh nộp, chờ gia sư chấm
  const from = vnTime(`${currentPeriod()}-01`, 0);
  const recent = pastSessions.filter((s) => vnTime(s.date, 18) >= from).at(-2) ?? pastSessions.at(-2);
  await parentClass.call('POST', `/engagements/${engagementId}/homework`, {
    sessionId: recent?.id, note: 'Con làm xong, câu 5 chưa chắc ạ.', fileIds: [await parentClass.upload('HOMEWORK', 'bai-lam.png')],
  });

  // Lời mời chưa ai nhận — để tự thử luồng phụ huynh mới mở link
  const pending = await tutor.call('POST', '/tutor/me/invites', {
    studentName: 'Lê Minh Khoa', subjectId: 'toan', gradeLevelId: 'lop_8', mode: 'ONLINE', hourlyRate: 180_000, sessionMinutes: 90,
    schedule: [{ dayOfWeek: 3, startMinute: 19 * 60 + 30 }, { dayOfWeek: 6, startMinute: 19 * 60 + 30 }], startDate: today,
    message: 'Chào chị, em gửi link lớp Toán của Khoa trên Learnly ạ.',
  });

  // ---- Phụ huynh tìm gia sư qua Learnly và đặt học thử ----
  console.log('• Phụ huynh đăng nhu cầu và đặt học thử…');
  await createUser(PARENT_TRIAL, 'PARENT');
  const parentTrial = new Agent('phụ huynh 1');
  await parentTrial.login(PARENT_TRIAL.phone);
  const student = await parentTrial.call('POST', '/students', {
    fullName: 'Trần Minh Anh', relationship: 'PARENT', gradeLevelId: 'lop_9', birthYear: 2012, learningNotes: 'Yếu hình học, hay mất tập trung', consent: true,
  });
  const req = await parentTrial.call('POST', '/requests', {
    studentId: student.id, subjectId: 'toan', gradeLevelId: 'lop_9', goalTagIds: ['on_thi_vao_10'],
    description: 'Con học lớp 9, yếu phần hình học, cần ôn thi vào 10 công lập trong năm nay.', mode: 'ONLINE',
    provinceCode: 1, budgetMin: 150_000, budgetMax: 250_000, sessionsPerWeek: 2, sessionMinutes: 90,
    preferredSlots: [1, 3].map((d) => ({ dayOfWeek: d, startMinute: 18 * 60, endMinute: 21 * 60 })),
  });
  await parentTrial.call('POST', `/requests/${req.id}/invite`, { tutorId: tutorUser.id, message: 'Chào cô, con em cần ôn hình học, cô nhận lớp tối thứ 2, thứ 4 được không ạ?' });
  const apps = await tutor.call('GET', '/tutor/applications');
  const app = apps.find((a: { requestId?: string; request?: { id: string } }) => (a.requestId ?? a.request?.id) === req.id) ?? apps[0];
  await tutor.call('POST', `/applications/${app.id}/tutor-confirm`, { message: 'Dạ được ạ, buổi đầu em sẽ kiểm tra đầu vào cho Minh Anh.' });
  const slots = await parentTrial.call('GET', `/tutors/${tutorUser.id}/free-slots?duration=90`);
  await parentTrial.call('POST', `/applications/${app.id}/accept`, { trialStartsAt: slots[0].startsAt });

  printAccounts(pending.code);
}

main()
  .catch((e) => { console.error('\n✗', e.message ?? e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
