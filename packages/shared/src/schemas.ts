import { z } from 'zod';
import {
  CREDENTIAL_TYPES, DISPUTE_TYPES, LEARNING_MODES, REPORT_TARGETS, TUTOR_TYPES,
} from './enums';
import { normalizePhoneVN } from './text';

const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizePhoneVN(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Số điện thoại không hợp lệ' });
      return z.NEVER;
    }
    return n;
  });

const password = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(128);
const name = z.string().trim().min(2, 'Tên quá ngắn').max(80);
const vnd = z.number().int().min(0).max(100_000_000);
const minuteOfDay = z.number().int().min(0).max(24 * 60);

export const weeklySlotSchema = z
  .object({ dayOfWeek: z.number().int().min(0).max(6), startMinute: minuteOfDay, endMinute: minuteOfDay })
  .refine((s) => s.endMinute - s.startMinute >= 30, 'Khung giờ tối thiểu 30 phút');

// ---------- Auth ----------
export const registerSchema = z.object({
  phone,
  password,
  fullName: name,
  role: z.enum(['PARENT', 'TUTOR', 'STUDENT']),
  /** Đồng ý điều khoản & chính sách dữ liệu (NĐ 13/2023) */
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Bạn cần đồng ý điều khoản sử dụng' }) }),
});
export const loginSchema = z.object({ phone, password: z.string().min(1) });
export const otpSendSchema = z.object({ phone, purpose: z.enum(['VERIFY_PHONE', 'RESET_PASSWORD']) });
export const otpVerifySchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Mã gồm 6 chữ số') });
export const resetPasswordSchema = z.object({ phone, code: z.string().regex(/^\d{6}$/), newPassword: password });
export const updateMeSchema = z.object({
  fullName: name.optional(),
  email: z.string().email().max(120).nullable().optional(),
  avatarFileId: z.string().uuid().nullable().optional(),
  addRole: z.enum(['PARENT', 'TUTOR', 'STUDENT']).optional(),
});

// ---------- Học sinh ----------
export const studentSchema = z.object({
  fullName: name,
  relationship: z.enum(['PARENT', 'SELF', 'RELATIVE']),
  birthYear: z.number().int().min(1950).max(new Date().getFullYear()).nullable().optional(),
  gradeLevelId: z.string().min(1),
  schoolName: z.string().trim().max(120).nullable().optional(),
  learningNotes: z.string().trim().max(1000).nullable().optional(),
  /** Phụ huynh xác nhận đồng ý cung cấp & xử lý dữ liệu của con */
  consent: z.literal(true, { errorMap: () => ({ message: 'Cần xác nhận đồng ý xử lý dữ liệu' }) }),
});

// ---------- Gia sư ----------
export const tutorProfileSchema = z.object({
  headline: z.string().trim().min(10, 'Tiêu đề tối thiểu 10 ký tự').max(120),
  bio: z.string().trim().min(100, 'Giới thiệu tối thiểu 100 ký tự để phụ huynh hiểu về bạn').max(3000),
  tutorType: z.enum(TUTOR_TYPES),
  educationSummary: z.string().trim().min(5).max(200),
  yearsExperience: z.number().int().min(0).max(50),
  teachesOnline: z.boolean(),
  teachesOffline: z.boolean(),
  hourlyRate: vnd.min(50_000, 'Học phí tối thiểu 50.000đ/giờ'),
  provinceCode: z.number().int(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
  birthYear: z.number().int().min(1940).max(new Date().getFullYear() - 16).nullable().optional(),
  isAcceptingStudents: z.boolean().default(true),
}).refine((v) => v.teachesOnline || v.teachesOffline, 'Chọn ít nhất một hình thức dạy');

export const tutorSubjectsSchema = z.object({
  items: z.array(z.object({ subjectId: z.string(), gradeLevelIds: z.array(z.string()).min(1) })).min(1).max(10),
  goalTagIds: z.array(z.string()).max(15).default([]),
});
export const tutorAvailabilitySchema = z.object({ slots: z.array(weeklySlotSchema).max(50) });
export const tutorAreasSchema = z.object({ wardCodes: z.array(z.number().int()).max(60) });
export const credentialSchema = z.object({
  type: z.enum(CREDENTIAL_TYPES),
  title: z.string().trim().min(2).max(160),
  issuer: z.string().trim().max(160).nullable().optional(),
  issuedYear: z.number().int().min(1950).max(new Date().getFullYear()).nullable().optional(),
  score: z.string().trim().max(40).nullable().optional(),
  fileIds: z.array(z.string().uuid()).min(1, 'Cần ảnh/scan giấy tờ').max(4),
});

export const tutorSearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  subjectId: z.string().optional(),
  gradeLevelId: z.string().optional(),
  mode: z.enum(['ONLINE', 'OFFLINE']).optional(),
  provinceCode: z.coerce.number().int().optional(),
  wardCode: z.coerce.number().int().optional(),
  minRate: z.coerce.number().int().optional(),
  maxRate: z.coerce.number().int().optional(),
  tutorType: z.enum(TUTOR_TYPES).optional(),
  sort: z.enum(['relevance', 'rating', 'price_asc', 'price_desc', 'newest']).default('relevance'),
  page: z.coerce.number().int().min(1).max(100).default(1),
});

// ---------- Nhu cầu & ghép nối ----------
export const learningRequestSchema = z
  .object({
    studentId: z.string().uuid(),
    subjectId: z.string(),
    gradeLevelId: z.string(),
    goalTagIds: z.array(z.string()).max(5).default([]),
    /** Không bắt buộc: phụ huynh chỉ cần chọn môn, lớp, nơi học, buổi học, học phí */
    description: z.string().trim().max(2000).default(''),
    mode: z.enum(LEARNING_MODES),
    provinceCode: z.number().int().nullable().optional(),
    wardCode: z.number().int().nullable().optional(),
    addressDetail: z.string().trim().max(200).nullable().optional(),
    budgetMin: vnd,
    budgetMax: vnd,
    sessionsPerWeek: z.number().int().min(1).max(7),
    sessionMinutes: z.number().int().min(45).max(240),
    preferredSlots: z.array(weeklySlotSchema).min(1, 'Chọn ít nhất một khung giờ').max(30),
    tutorGenderPref: z.enum(['MALE', 'FEMALE']).nullable().optional(),
    /** Đặt trực tiếp từ hồ sơ gia sư */
    directTutorId: z.string().uuid().nullable().optional(),
    directMessage: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((v) => v.budgetMax >= v.budgetMin, { message: 'Ngân sách tối đa phải ≥ tối thiểu', path: ['budgetMax'] })
  .refine((v) => v.mode === 'ONLINE' || (v.provinceCode && v.wardCode), {
    message: 'Học tại nhà cần chọn tỉnh/thành và phường/xã', path: ['wardCode'],
  });

export const inviteSchema = z.object({ tutorId: z.string().uuid(), message: z.string().trim().max(1000).optional() });
export const applySchema = z.object({
  message: z.string().trim().min(30, 'Lời nhắn tối thiểu 30 ký tự: kinh nghiệm phù hợp, cách bạn sẽ dạy').max(1500),
  proposedRate: vnd.min(50_000),
});
export const tutorConfirmSchema = z.object({
  message: z.string().trim().max(1500).optional(),
  proposedRate: vnd.min(50_000).optional(),
});
export const acceptApplicationSchema = z.object({ trialStartsAt: z.string().datetime({ offset: true }) });
export const adminProposeSchema = z.object({ tutorId: z.string().uuid(), message: z.string().trim().max(1000).optional() });

// ---------- Lớp học & buổi học ----------
export const trialDecisionSchema = z.discriminatedUnion('continue', [
  z.object({
    continue: z.literal(true),
    feedback: z.string().trim().max(1000).optional(),
    schedule: z.array(z.object({
      dayOfWeek: z.number().int().min(0).max(6),
      startMinute: minuteOfDay,
    })).min(1).max(7),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({
    continue: z.literal(false),
    feedback: z.string().trim().min(5, 'Cho Learnly biết lý do để tìm gia sư phù hợp hơn').max(1000),
  }),
]);
export const completeSessionSchema = z.object({
  tutorSummary: z.string().trim().min(20, 'Tóm tắt buổi học tối thiểu 20 ký tự').max(3000),
  topicsCovered: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  homework: z.string().trim().max(2000).nullable().optional(),
  studentEngagement: z.number().int().min(1).max(5).nullable().optional(),
});
export const cancelSessionSchema = z.object({ reason: z.string().trim().min(5).max(500) });
export const addSessionSchema = z.object({ startsAt: z.string().datetime({ offset: true }) });
export const endEngagementSchema = z.object({ reason: z.string().trim().min(5).max(500) });

// ---------- Đánh giá, khiếu nại, báo cáo ----------
export const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  criteria: z.object({
    expertise: z.number().int().min(1).max(5),
    punctuality: z.number().int().min(1).max(5),
    communication: z.number().int().min(1).max(5),
  }).optional(),
  comment: z.string().trim().min(10, 'Nhận xét tối thiểu 10 ký tự').max(2000),
});
export const reviewReplySchema = z.object({ reply: z.string().trim().min(5).max(1000) });
export const disputeSchema = z.object({
  engagementId: z.string().uuid(),
  sessionId: z.string().uuid().nullable().optional(),
  type: z.enum(DISPUTE_TYPES),
  description: z.string().trim().min(20).max(3000),
});
export const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().uuid(),
  reason: z.string().trim().min(5).max(200),
  details: z.string().trim().max(2000).optional(),
});
export const resolveCaseSchema = z.object({
  status: z.enum(['RESOLVED', 'REJECTED']),
  resolution: z.string().trim().min(5).max(2000),
});

// ---------- Tin nhắn ----------
export const MAX_MESSAGE_FILES = 6;
export const sendMessageSchema = z.object({
  body: z.string().trim().max(4000).default(''),
  fileIds: z.array(z.string().uuid()).max(MAX_MESSAGE_FILES, `Tối đa ${MAX_MESSAGE_FILES} tệp mỗi tin nhắn`).default([]),
}).refine((v) => v.body.length > 0 || v.fileIds.length > 0, { message: 'Nhập tin nhắn hoặc đính kèm ảnh', path: ['body'] });

// ---------- Admin ----------
export const reasonSchema = z.object({ reason: z.string().trim().min(5).max(1000) });
export const noteSchema = z.object({ note: z.string().trim().max(1000).optional() });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LearningRequestInput = z.infer<typeof learningRequestSchema>;
export type TutorProfileInput = z.infer<typeof tutorProfileSchema>;
export type TutorSearchInput = z.infer<typeof tutorSearchSchema>;
export type TrialDecisionInput = z.infer<typeof trialDecisionSchema>;
