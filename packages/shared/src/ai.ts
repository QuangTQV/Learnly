import { z } from 'zod';

/** Tính năng AI (khớp enum AiFeature trong DB). */
export const AI_FEATURES = ['LESSON_PLAN', 'WORKSHEET', 'SESSION_NOTE', 'PROFILE_WRITER', 'PROGRESS_REPORT', 'REQUEST_ASSIST'] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const AI_FEATURE_LABELS: Record<AiFeature, string> = {
  LESSON_PLAN: 'Giáo án',
  WORKSHEET: 'Phiếu bài tập',
  SESSION_NOTE: 'Nhận xét buổi học',
  PROFILE_WRITER: 'Viết hồ sơ',
  PROGRESS_REPORT: 'Báo cáo tiến bộ',
  REQUEST_ASSIST: 'Điền yêu cầu tìm gia sư',
};

export const WORKSHEET_DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD', 'MIXED'] as const;
export const WORKSHEET_FORMATS = ['MULTIPLE_CHOICE', 'SHORT_ANSWER', 'ESSAY', 'MIXED'] as const;
export const AI_DIFFICULTY_LABELS = { EASY: 'Cơ bản', MEDIUM: 'Trung bình', HARD: 'Nâng cao', MIXED: 'Phân hóa (dễ → khó)' } as const;
export const AI_FORMAT_LABELS = { MULTIPLE_CHOICE: 'Trắc nghiệm', SHORT_ANSWER: 'Trả lời ngắn', ESSAY: 'Tự luận', MIXED: 'Kết hợp' } as const;

const topic = z.string().trim().min(3, 'Nhập chủ đề/bài học (tối thiểu 3 ký tự)').max(200);
const notes = z.string().trim().max(1500).optional();
/** Lớp học (engagement) để AI dùng bối cảnh học sinh; hoặc chọn môn + lớp thủ công. */
const target = {
  engagementId: z.string().uuid().nullable().optional(),
  subjectId: z.string().min(1).max(50).optional(),
  gradeLevelId: z.string().min(1).max(50).optional(),
};
const needsTarget = (v: { engagementId?: string | null; subjectId?: string; gradeLevelId?: string }) => !!v.engagementId || (!!v.subjectId && !!v.gradeLevelId);
const targetMsg = { message: 'Chọn lớp học, hoặc chọn môn và lớp', path: ['subjectId'] };

export const aiLessonPlanSchema = z.object({
  ...target,
  topic,
  durationMinutes: z.number().int().min(30).max(180).default(90),
  notes,
}).refine(needsTarget, targetMsg);

export const aiWorksheetSchema = z.object({
  ...target,
  topic,
  difficulty: z.enum(WORKSHEET_DIFFICULTIES).default('MIXED'),
  format: z.enum(WORKSHEET_FORMATS).default('MIXED'),
  questionCount: z.number().int().min(3).max(20).default(8),
  notes,
}).refine(needsTarget, targetMsg);

export const aiSessionNoteSchema = z.object({
  sessionId: z.string().uuid(),
  roughNotes: z.string().trim().min(10, 'Ghi nhanh vài ý về buổi học (tối thiểu 10 ký tự)').max(2000),
});

export const aiProfileWriterSchema = z.object({
  roughNotes: z.string().trim().min(20, 'Kể vài ý về bản thân (tối thiểu 20 ký tự)').max(2000),
});

export const aiRequestAssistSchema = z.object({
  text: z.string().trim().min(15, 'Mô tả nhu cầu (tối thiểu 15 ký tự)').max(1500),
});

export const aiShareSchema = z.object({ engagementId: z.string().uuid() });

// ---------- Kết quả trả về (dùng chung cho API và web) ----------
export interface LessonPlanOutput {
  title: string;
  objectives: string[];
  materials: string[];
  activities: { minutes: number; name: string; description: string }[];
  homework: string;
  differentiation: string;
  assessment: string;
  tutorNotes: string;
}
export interface WorksheetQuestion {
  number: number;
  type: 'MULTIPLE_CHOICE' | 'SHORT_ANSWER' | 'ESSAY';
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  content: string;
  choices: string[];
  answer: string;
  solution: string;
}
export interface WorksheetOutput { title: string; instructions: string; questions: WorksheetQuestion[] }
export interface SessionNoteOutput { summary: string; topicsCovered: string[]; homework: string; nextFocus: string }
export interface ProfileWriterOutput { headline: string; bio: string; suggestions: string[] }
export interface ProgressReportOutput {
  overview: string;
  strengths: string[];
  improvements: string[];
  topicsCovered: string[];
  attendance: string;
  homeAdvice: string[];
  nextSteps: string[];
}
export interface RequestAssistOutput {
  subjectId: string | null;
  gradeLevelId: string | null;
  goalTagIds: string[];
  mode: 'ONLINE' | 'OFFLINE' | 'EITHER' | null;
  sessionsPerWeek: number | null;
  sessionMinutes: number | null;
  budgetMin: number | null;
  budgetMax: number | null;
  preferredSlots: { dayOfWeek: number; startMinute: number; endMinute: number }[];
  tutorGenderPref: 'MALE' | 'FEMALE' | null;
  description: string;
  missing: string[];
}
