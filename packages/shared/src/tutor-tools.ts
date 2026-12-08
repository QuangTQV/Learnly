import { z } from 'zod';
import { LEARNING_MODES } from './enums';
import { normalizeVi, formatVnd } from './text';
import { studentSchema } from './schemas';

// =====================================================================
// Công cụ quản lý lớp cho gia sư: mời học sinh sẵn có, học phí, bài tập
// =====================================================================

/** Ngân hàng hỗ trợ VietQR (mã BIN theo NAPAS). */
export const BANKS = [
  { bin: '970436', code: 'VCB', name: 'Vietcombank' },
  { bin: '970415', code: 'CTG', name: 'VietinBank' },
  { bin: '970418', code: 'BIDV', name: 'BIDV' },
  { bin: '970405', code: 'AGR', name: 'Agribank' },
  { bin: '970407', code: 'TCB', name: 'Techcombank' },
  { bin: '970422', code: 'MB', name: 'MB Bank' },
  { bin: '970416', code: 'ACB', name: 'ACB' },
  { bin: '970432', code: 'VPB', name: 'VPBank' },
  { bin: '970423', code: 'TPB', name: 'TPBank' },
  { bin: '970403', code: 'STB', name: 'Sacombank' },
  { bin: '970437', code: 'HDB', name: 'HDBank' },
  { bin: '970441', code: 'VIB', name: 'VIB' },
  { bin: '970443', code: 'SHB', name: 'SHB' },
  { bin: '970431', code: 'EIB', name: 'Eximbank' },
  { bin: '970426', code: 'MSB', name: 'MSB' },
  { bin: '970448', code: 'OCB', name: 'OCB' },
  { bin: '970440', code: 'SEAB', name: 'SeABank' },
  { bin: '970449', code: 'LPB', name: 'LPBank' },
  { bin: '970428', code: 'NAB', name: 'Nam A Bank' },
  { bin: '970409', code: 'BAB', name: 'Bac A Bank' },
  { bin: '970425', code: 'ABB', name: 'ABBANK' },
  { bin: '970427', code: 'VAB', name: 'VietABank' },
  { bin: '970452', code: 'KLB', name: 'KienlongBank' },
  { bin: '970454', code: 'BVB', name: 'BVBank' },
  { bin: '970419', code: 'NCB', name: 'NCB' },
  { bin: '970412', code: 'PVCB', name: 'PVcomBank' },
  { bin: '970400', code: 'SGB', name: 'Saigonbank' },
  { bin: '970430', code: 'PGB', name: 'PGBank' },
  { bin: '970408', code: 'GPB', name: 'GPBank' },
  { bin: '970424', code: 'SHBVN', name: 'Shinhan Bank' },
  { bin: '970457', code: 'WVN', name: 'Woori Bank' },
  { bin: '970458', code: 'UOB', name: 'UOB' },
] as const;

export function bankByBin(bin: string) {
  return BANKS.find((b) => b.bin === bin) ?? null;
}

/** CRC16-CCITT (poly 0x1021, init 0xFFFF) theo chuẩn EMVCo. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(input)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** Nội dung chuyển khoản: chữ in hoa không dấu, chỉ chữ/số/khoảng trắng (mọi ngân hàng đều chấp nhận). */
export function transferNote(text: string, max = 25): string {
  return normalizeVi(text).toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Chuỗi VietQR (chuẩn EMVCo/NAPAS 247) để quét bằng mọi app ngân hàng.
 * Tạo hoàn toàn cục bộ, không gọi dịch vụ ngoài.
 */
export function buildVietQr(input: { bin: string; accountNo: string; amount?: number; note?: string }): string {
  const beneficiary = tlv('00', input.bin) + tlv('01', input.accountNo);
  const merchant = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  let payload = tlv('00', '01') + tlv('01', input.amount ? '12' : '11') + tlv('38', merchant) + tlv('53', '704');
  if (input.amount) payload += tlv('54', String(Math.round(input.amount)));
  payload += tlv('58', 'VN');
  const note = input.note ? transferNote(input.note) : '';
  if (note) payload += tlv('62', tlv('08', note));
  payload += '6304';
  return payload + crc16(payload);
}

/** Nội dung chuyển khoản cho hóa đơn học phí. */
export function invoiceTransferNote(invoiceNumber: number, studentName: string, period: string) {
  const given = studentName.trim().split(/\s+/).pop() ?? '';
  const [y, m] = period.split('-');
  return transferNote(`HP${invoiceNumber} ${given} T${Number(m)} ${y}`);
}

// ---------------- Học phí ----------------

/** Học phí một buổi, làm tròn tới 1.000đ. */
export function sessionFee(hourlyRate: number, minutes: number) {
  return Math.round((hourlyRate * minutes) / 60 / 1000) * 1000;
}

export interface BillableSessionLike {
  id: string;
  startsAt: Date | string;
  endsAt: Date | string;
  status: string;
  isLateCancel: boolean;
  cancelledById: string | null;
}

export const BILLING_REASON_LABELS = {
  COMPLETED: 'Đã học',
  NO_SHOW_STUDENT: 'Học sinh vắng không báo',
  LATE_CANCEL: 'Phụ huynh hủy muộn',
} as const;
export type BillingReason = keyof typeof BILLING_REASON_LABELS;

/**
 * Các buổi có thể tính tiền trong kỳ và đề xuất mặc định:
 * buổi đã học và buổi học sinh vắng không báo được tính; buổi phụ huynh hủy muộn để gia sư tự quyết (mặc định không tính).
 * Buổi gia sư hủy hoặc gia sư vắng không bao giờ được tính.
 */
export function billableSessions(sessions: BillableSessionLike[], tutorId: string, hourlyRate: number) {
  const out: { sessionId: string; startsAt: string; minutes: number; reason: BillingReason; amount: number; suggested: boolean }[] = [];
  for (const s of sessions) {
    const minutes = Math.round((new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60_000);
    let reason: BillingReason | null = null;
    if (s.status === 'COMPLETED') reason = 'COMPLETED';
    else if (s.status === 'NO_SHOW_STUDENT') reason = 'NO_SHOW_STUDENT';
    else if (s.status === 'CANCELLED' && s.isLateCancel && s.cancelledById && s.cancelledById !== tutorId) reason = 'LATE_CANCEL';
    if (!reason) continue;
    out.push({
      sessionId: s.id, startsAt: new Date(s.startsAt).toISOString(), minutes, reason,
      amount: sessionFee(hourlyRate, minutes), suggested: reason !== 'LATE_CANCEL',
    });
  }
  return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export const INVOICE_STATUS_LABELS = {
  SENT: 'Chờ thanh toán',
  PARENT_MARKED_PAID: 'Phụ huynh báo đã chuyển',
  PAID: 'Đã nhận tiền',
  VOID: 'Đã hủy',
} as const;

export function formatPeriod(period: string) {
  const [y, m] = period.split('-');
  return `tháng ${Number(m)}/${y}`;
}

export const HOMEWORK_STATUS_LABELS = { SUBMITTED: 'Chờ chấm', REVIEWED: 'Đã chấm' } as const;

// ---------------- Schemas ----------------

const minuteOfDay = z.number().int().min(0).max(24 * 60);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ');

export const classInviteSchema = z.object({
  studentName: z.string().trim().min(2, 'Nhập tên học sinh').max(80),
  subjectId: z.string().min(1, 'Chọn môn'),
  gradeLevelId: z.string().min(1, 'Chọn lớp'),
  mode: z.enum(LEARNING_MODES),
  hourlyRate: z.number().int().min(50_000, 'Học phí tối thiểu 50.000đ/giờ').max(2_000_000),
  sessionMinutes: z.union([z.literal(60), z.literal(90), z.literal(120)]),
  schedule: z.array(z.object({ dayOfWeek: z.number().int().min(0).max(6), startMinute: minuteOfDay })).min(1, 'Chọn ít nhất một buổi trong tuần').max(7),
  startDate: isoDate,
  locationNote: z.string().trim().max(300).nullable().optional(),
  message: z.string().trim().max(500).nullable().optional(),
});
export type ClassInviteInput = z.infer<typeof classInviteSchema>;

export const acceptInviteSchema = z
  .object({
    studentId: z.string().uuid().optional(),
    student: studentSchema.optional(),
  })
  .refine((v) => !!v.studentId !== !!v.student, 'Chọn một học sinh có sẵn hoặc nhập thông tin học sinh mới');

export const tutorBankSchema = z.object({
  bankBin: z.string().refine((b) => !!bankByBin(b), 'Chọn ngân hàng'),
  bankAccountNo: z.string().trim().regex(/^[0-9A-Za-z]{4,19}$/, 'Số tài khoản gồm 4–19 chữ số/chữ cái'),
  bankAccountName: z.string().trim().min(2).max(50).transform((v) => transferNote(v, 50)),
});

export const createInvoiceSchema = z
  .object({
    period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Kỳ không hợp lệ'),
    sessionIds: z.array(z.string().uuid()).max(62),
    adjustment: z.number().int().min(-10_000_000).max(10_000_000).default(0),
    adjustmentNote: z.string().trim().max(200).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    dueInDays: z.number().int().min(1).max(30).default(7),
  })
  .refine((v) => v.adjustment === 0 || !!v.adjustmentNote, { message: 'Ghi rõ lý do khoản điều chỉnh', path: ['adjustmentNote'] });

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

export const homeworkSubmitSchema = z.object({
  sessionId: z.string().uuid().nullable().optional(),
  generationId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  fileIds: z.array(z.string().uuid()).min(1, 'Đính kèm ít nhất một ảnh bài làm').max(6),
});

export const homeworkReviewSchema = z.object({
  feedback: z.string().trim().min(2, 'Nhập nhận xét').max(2000),
  score: z.number().int().min(0).max(10).nullable().optional(),
});

/** Tóm tắt lời mời để hiển thị (dùng ở cả API và web). */
export function describeInviteFee(hourlyRate: number, sessionMinutes: number) {
  return `${formatVnd(sessionFee(hourlyRate, sessionMinutes))}/buổi ${sessionMinutes} phút`;
}

// ---------------- Chống lừa đảo ----------------

/**
 * Tên chủ tài khoản ngân hàng có khớp họ tên (đã xác minh theo CCCD) không.
 * So sánh không dấu, không phân biệt hoa thường, bỏ khoảng trắng thừa.
 */
export function bankNameMatches(accountName: string, fullName: string): boolean {
  const norm = (v: string) => normalizeVi(v).toUpperCase().split(' ').filter(Boolean).join(' ');
  return !!norm(accountName) && norm(accountName) === norm(fullName);
}

const PREPAY_PATTERNS = [
  /\b(chuyen khoan|ck|dong|tra|thanh toan|gui|nop)( tien)?( hoc phi)?( cho (minh|em|anh|chi|co|thay))? truoc\b/,
  /\b(dat|tien|dong) coc\b/,
  /\btron goi\b/,
  /\b(dong|tra|thanh toan|chuyen)( truoc)? (\d+|mot|hai|ba|bon|sau) (thang|khoa|buoi)\b/,
];

/** Tin nhắn đề nghị trả tiền trước / đặt cọc / đóng trọn gói ngoài hóa đơn Learnly. */
export function detectPrepaymentRequest(text: string): boolean {
  const t = normalizeVi(text);
  return PREPAY_PATTERNS.some((p) => p.test(t));
}

export const PREPAYMENT_WARNING =
  'Cảnh báo an toàn: Learnly không yêu cầu đặt cọc hay đóng học phí trước. Học phí qua Learnly chỉ tính các buổi đã học, ' +
  'thanh toán theo hóa đơn trong trang lớp học. Không chuyển tiền trước theo đề nghị qua tin nhắn.';

const SHORT_DAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/**
 * Lịch tuần dạng ngắn cho người đọc: gộp các ngày cùng giờ, dãy ngày liên tiếp viết gọn.
 * Ví dụ: T2 đến T7 lúc 18:00 → "T2–T7 · 18:00"; T3, T6 lúc 18:00 và CN lúc 8:00 → "T3, T6 · 18:00; CN · 08:00".
 */
export function describeWeeklySchedule(slots: { dayOfWeek: number; startMinute: number }[]): string {
  const byTime = new Map<number, number[]>();
  for (const s of slots) byTime.set(s.startMinute, [...(byTime.get(s.startMinute) ?? []), s.dayOfWeek]);
  const order = (d: number) => (d === 0 ? 7 : d); // tuần bắt đầu từ thứ 2
  return [...byTime.entries()]
    .sort((a, b) => Math.min(...a[1].map(order)) - Math.min(...b[1].map(order)) || a[0] - b[0])
    .map(([minute, days]) => {
      const sorted = [...new Set(days.map(order))].sort((a, b) => a - b);
      const parts: string[] = [];
      for (let i = 0; i < sorted.length; ) {
        let j = i;
        while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
        const label = (d: number) => SHORT_DAY[d % 7];
        if (j - i >= 2) parts.push(`${label(sorted[i])}–${label(sorted[j])}`);
        else for (let k = i; k <= j; k++) parts.push(label(sorted[k]));
        i = j + 1;
      }
      const hh = String(Math.floor(minute / 60)).padStart(2, '0');
      const mm = String(minute % 60).padStart(2, '0');
      return `${parts.join(', ')} · ${hh}:${mm}`;
    })
    .join('; ');
}
