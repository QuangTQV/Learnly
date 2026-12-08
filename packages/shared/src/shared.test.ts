import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeVi, normalizePhoneVN, detectContactInfo, calcConnectionFee,
  fromVnLocal, toVnParts, countFittingSessions, describeWeeklySchedule, subtractBusy,
} from './index';

test('normalizeVi bỏ dấu và chuẩn hóa', () => {
  assert.equal(normalizeVi('  Toán   Lớp 9 – Đà Nẵng '), 'toan lop 9 da nang');
});

test('normalizePhoneVN', () => {
  assert.equal(normalizePhoneVN('0912 345 678'), '+84912345678');
  assert.equal(normalizePhoneVN('+84 912.345.678'), '+84912345678');
  assert.equal(normalizePhoneVN('0212345678'), null);
  assert.equal(normalizePhoneVN('12345'), null);
});

test('detectContactInfo', () => {
  assert.ok(detectContactInfo('gọi mình 0912 345 678 nhé'));
  assert.ok(detectContactInfo('không chín một hai ba bốn năm sáu bảy tám'));
  assert.ok(detectContactInfo('add zalo.me/abc'));
  assert.ok(detectContactInfo('mail: a.b@gmail.com'));
  assert.ok(!detectContactInfo('Con học lớp 9, ba năm nay mất gốc, học phí 300.000 một buổi, tối thứ hai và thứ sáu'));
});

test('calcConnectionFee có sàn và trần', () => {
  // 200k/h × 1.5h × 2 buổi × 4 tuần = 2.4tr → 25% = 600k
  assert.deepEqual(calcConnectionFee({ hourlyRate: 200_000, sessionMinutes: 90, sessionsPerWeek: 2 }), { amount: 600_000, monthlyTuition: 2_400_000 });
  assert.equal(calcConnectionFee({ hourlyRate: 50_000, sessionMinutes: 60, sessionsPerWeek: 1 }).amount, 100_000);
  assert.equal(calcConnectionFee({ hourlyRate: 1_000_000, sessionMinutes: 120, sessionsPerWeek: 5 }).amount, 1_500_000);
});

test('giờ VN', () => {
  const d = fromVnLocal('2026-12-07', 19 * 60);
  assert.equal(d.toISOString(), '2026-12-07T12:00:00.000Z');
  assert.deepEqual(toVnParts(d).minuteOfDay, 19 * 60);
  assert.equal(toVnParts(d).dayOfWeek, 1);
});

test('countFittingSessions', () => {
  const tutor = [{ dayOfWeek: 2, startMinute: 1080, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1140, endMinute: 1200 }];
  const want = [{ dayOfWeek: 2, startMinute: 1140, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1080, endMinute: 1260 }];
  assert.equal(countFittingSessions(tutor, want, 90), 1);
  assert.equal(countFittingSessions(tutor, want, 60), 2);
});

// ---------- Công cụ gia sư ----------
import { crc16, buildVietQr, transferNote, invoiceTransferNote, billableSessions, sessionFee, tutorBankSchema, createInvoiceSchema } from './index';

test('crc16 CCITT-FALSE theo vector chuẩn', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('buildVietQr: cấu trúc EMVCo + CRC hợp lệ', () => {
  const qr = buildVietQr({ bin: '970436', accountNo: '0011001234567', amount: 1_200_000, note: 'HP12 Minh T12 2026' });
  assert.ok(qr.startsWith('000201010212'));
  assert.ok(qr.includes('0010A000000727'));
  assert.ok(qr.includes('00069704360113' + '0011001234567'));
  assert.ok(qr.includes('0208QRIBFTTA'));
  assert.ok(qr.includes('5303704') && qr.includes('54071200000') && qr.includes('5802VN'));
  assert.ok(qr.includes('62220818HP12 MINH T12 2026'));
  assert.equal(qr.slice(-4), crc16(qr.slice(0, -4)));
  // Không có số tiền: QR tĩnh
  assert.ok(buildVietQr({ bin: '970436', accountNo: '123456' }).startsWith('000201010211'));
});

test('transferNote bỏ dấu, bỏ ký tự đặc biệt, giới hạn độ dài', () => {
  assert.equal(transferNote('Học phí Đức – tháng 9!'), 'HOC PHI DUC THANG 9');
  assert.equal(invoiceTransferNote(57, 'Nguyễn Văn Đạt', '2026-09'), 'HP57 DAT T9 2026');
  assert.ok(transferNote('a'.repeat(40)).length <= 25);
});

test('billableSessions: tính đúng buổi, không tính buổi gia sư hủy', () => {
  const t = 'tutor';
  const base = { isLateCancel: false, cancelledById: null };
  const s = (id: string, status: string, extra: Partial<{ isLateCancel: boolean; cancelledById: string | null }> = {}) => ({
    id, status, startsAt: `2026-09-0${id}T11:00:00.000Z`, endsAt: `2026-09-0${id}T12:30:00.000Z`, ...base, ...extra,
  });
  const items = billableSessions([
    s('1', 'COMPLETED'), s('2', 'NO_SHOW_STUDENT'), s('3', 'CANCELLED', { isLateCancel: true, cancelledById: 'parent' }),
    s('4', 'CANCELLED', { isLateCancel: true, cancelledById: t }), s('5', 'NO_SHOW_TUTOR'), s('6', 'SCHEDULED'),
  ], t, 200_000);
  assert.deepEqual(items.map((i) => [i.sessionId, i.reason, i.suggested, i.amount]), [
    ['1', 'COMPLETED', true, 300_000], ['2', 'NO_SHOW_STUDENT', true, 300_000], ['3', 'LATE_CANCEL', false, 300_000],
  ]);
  assert.equal(sessionFee(180_000, 90), 270_000);
  assert.equal(sessionFee(175_000, 90), 263_000);
});

test('schema ngân hàng và hóa đơn', () => {
  assert.equal(tutorBankSchema.parse({ bankBin: '970436', bankAccountNo: '0011001234567', bankAccountName: 'Nguyễn Thị Hoa' }).bankAccountName, 'NGUYEN THI HOA');
  assert.equal(tutorBankSchema.safeParse({ bankBin: '123', bankAccountNo: '0011', bankAccountName: 'A B' }).success, false);
  assert.equal(createInvoiceSchema.safeParse({ period: '2026-09', sessionIds: [], adjustment: 50_000 }).success, false);
  assert.equal(createInvoiceSchema.safeParse({ period: '2026-13', sessionIds: [] }).success, false);
});

import { bankNameMatches, detectPrepaymentRequest, parseTutorQuery, redactContacts, detectContactInfo as hasContact } from './index';

test('bankNameMatches: không dấu, không phân biệt hoa thường', () => {
  assert.equal(bankNameMatches('NGUYEN THI LAN', 'Nguyễn  Thị Lan'), true);
  assert.equal(bankNameMatches('TRAN VAN B', 'Nguyễn Thị Lan'), false);
  assert.equal(bankNameMatches('NGUYEN LAN', 'Nguyễn Thị Lan'), false);
  assert.equal(bankNameMatches('', ''), false);
});

test('detectPrepaymentRequest: bắt đề nghị trả trước, không bắt câu bình thường', () => {
  for (const t of ['Chị chuyển khoản trước cho em nhé', 'Anh đặt cọc 500k giúp em', 'Đóng trọn gói 3 tháng được giảm 10%', 'ck trước giúp em', 'Phụ huynh đóng 2 tháng một lần', 'Gửi tiền học phí trước cho cô']) {
    assert.equal(detectPrepaymentRequest(t), true, t);
  }
  for (const t of ['Buổi trước con làm bài tốt', 'Hôm nay học trước bài 5 nhé', 'Cảm ơn cô, con tiến bộ nhiều', 'Mình học thứ 3 trước 7h được không']) {
    assert.equal(detectPrepaymentRequest(t), false, t);
  }
});

test('describeWeeklySchedule gộp ngày cùng giờ và dãy liên tiếp', () => {
  const at = (days: number[], m: number) => days.map((d) => ({ dayOfWeek: d, startMinute: m }));
  assert.equal(describeWeeklySchedule(at([0, 1, 2, 3, 4, 5, 6], 1080)), 'T2–CN · 18:00');
  assert.equal(describeWeeklySchedule(at([2, 5], 1080)), 'T3, T6 · 18:00');
  assert.equal(describeWeeklySchedule([...at([2, 5], 1080), ...at([0], 480)]), 'T3, T6 · 18:00; CN · 08:00');
  assert.equal(describeWeeklySchedule(at([1, 2, 3, 5], 1110)), 'T2–T4, T6 · 18:30');
});

test('subtractBusy cắt bỏ khung đã có lớp khỏi lịch rảnh', () => {
  const slots = [{ dayOfWeek: 2, startMinute: 1050, endMinute: 1290 }, { dayOfWeek: 4, startMinute: 1080, endMinute: 1260 }];
  // T3 17:30–21:30 có lớp 18:00–19:30 → còn 17:30–18:00 và 19:30–21:30; T5 không bị ảnh hưởng
  assert.deepEqual(subtractBusy(slots, [{ dayOfWeek: 2, startMinute: 1080, endMinute: 1170 }]), [
    { dayOfWeek: 2, startMinute: 1050, endMinute: 1080 }, { dayOfWeek: 2, startMinute: 1170, endMinute: 1290 },
    { dayOfWeek: 4, startMinute: 1080, endMinute: 1260 },
  ]);
  // Lớp phủ kín cả khung → khung biến mất
  assert.deepEqual(subtractBusy([slots[1]], [{ dayOfWeek: 4, startMinute: 1000, endMinute: 1300 }]), []);
  // Sau khi trừ, chỉ còn 1 buổi 90 phút khớp thay vì 2
  const pref = [{ dayOfWeek: 2, startMinute: 1080, endMinute: 1260 }, { dayOfWeek: 4, startMinute: 1080, endMinute: 1260 }];
  const net = subtractBusy(slots, [{ dayOfWeek: 2, startMinute: 1080, endMinute: 1170 }, { dayOfWeek: 2, startMinute: 1170, endMinute: 1260 }]);
  assert.equal(countFittingSessions(net, pref, 90), 1);
});

test('parseTutorQuery: hiểu câu tìm kiếm tự nhiên', () => {
  assert.deepEqual(parseTutorQuery('toán lớp 11, yếu phần hình học không gian'), { subjectId: 'toan', gradeLevelId: 'lop_11', terms: ['hinh', 'gian'], phrase: 'hinh hoc khong gian' });
  assert.deepEqual(parseTutorQuery('Con cần ôn thi vào 10 môn văn, học online'), { subjectId: 'ngu_van', gradeLevelId: 'lop_9', mode: 'ONLINE', terms: [], phrase: '' });
  assert.equal(parseTutorQuery('tiếng anh giao tiếp').subjectId, 'tieng_anh');
  assert.equal(parseTutorQuery('IELTS 7.0').subjectId, 'tieng_anh');
  assert.equal(parseTutorQuery('lý lớp 10').subjectId, 'vat_ly');
  // Tên người: "Văn", "Hòa" không bị hiểu nhầm là môn
  assert.deepEqual(parseTutorQuery('Nguyễn Văn Hòa'), { terms: ['nguyen', 'van', 'hoa'], phrase: 'nguyen van hoa' });
  assert.deepEqual(parseTutorQuery('lớp 12'), { gradeLevelId: 'lop_12', terms: [], phrase: '' });
});

test('parseTutorQuery: tỉnh, học phí, loại gia sư, gõ sai', () => {
  const a = parseTutorQuery('cô giáo dạy toán lớp 9 ở Hà Nội dưới 200k');
  assert.equal(a.provinceCode, 1); assert.equal(a.maxRate, 200_000); assert.equal(a.tutorType, 'TEACHER'); assert.equal(a.subjectId, 'toan'); assert.equal(a.gradeLevelId, 'lop_9');
  assert.equal(parseTutorQuery('tiếng anh sài gòn khoảng 250 nghìn/giờ').provinceCode, 79);
  assert.equal(parseTutorQuery('tiếng anh sài gòn khoảng 250 nghìn/giờ').maxRate, 300_000);
  assert.equal(parseTutorQuery('sinh viên dạy hóa học tp hcm').tutorType, 'UNIVERSITY_STUDENT');
  assert.equal(parseTutorQuery('tona lop 10').subjectId, 'toan');
  assert.equal(parseTutorQuery('tieng ang giao tiep').subjectId, 'tieng_anh');
  assert.equal(parseTutorQuery('vat lyy 12').subjectId, 'vat_ly');
  // Không đoán bừa: "tin" đứng một mình (không có lớp) không thành môn Tin học
  assert.equal(parseTutorQuery('tin cậy').subjectId, undefined);
});

test('redactContacts: che SĐT, email, link, mạng xã hội trong CV', () => {
  const cv = 'Nguyễn Văn A\nSĐT: 0912 345 678 / +84 987.654.321\nEmail: a.nguyen@gmail.com\nZalo: 0901234567\nfacebook.com/anguyen\nhttps://linkedin.com/in/a\nĐH Sư phạm Hà Nội, GPA 3.6, 3 năm dạy Toán 9';
  const out = redactContacts(cv);
  assert.equal(hasContact(out), false);
  assert.match(out, /ĐH Sư phạm Hà Nội, GPA 3\.6, 3 năm dạy Toán 9/);
});
