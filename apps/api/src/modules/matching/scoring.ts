/**
 * Chấm điểm phù hợp gia sư ↔ nhu cầu (rule-based, minh bạch, không tốn chi phí AI).
 * Đặc tả: docs/04-luong-nghiep-vu.md — Luồng 8. Hàm thuần, không truy cập DB, để test dễ dàng.
 */
import { countFittingSessions, formatVnd, WeeklySlot } from '@learnly/shared';

export const ALGORITHM_VERSION = 'rules-v2';

/**
 * Trọng số ban đầu theo kinh nghiệm thị trường gia sư; sẽ hiệu chỉnh bằng số liệu thật
 * (trang admin "Thuật toán": tỉ lệ học thử → học tiếp theo từng tiêu chí, xem metrics.ts).
 */
export const WEIGHTS = {
  schedule: 0.25,
  budget: 0.175,
  experience: 0.15,
  reputation: 0.15,
  proximity: 0.125,
  reliability: 0.1,
  verification: 0.05,
} as const;

/** Điểm khoảng cách khi học tại nhà mà gia sư chỉ ở cùng tỉnh/thành (chưa đăng ký phường của phụ huynh). */
const SAME_PROVINCE_PROXIMITY = 0.35;
/** Điểm khi phụ huynh chấp nhận cả hai hình thức mà gia sư chỉ dạy online. */
const ONLINE_ONLY_PROXIMITY = 0.6;
/** Số lời mời chưa trả lời mà từ đó gia sư bị giảm hạng tối đa — tránh dồn lời mời vào vài người. */
const PENDING_INVITES_SATURATION = 6;
const MAX_LOAD_PENALTY = 0.2;

export type Criterion = keyof typeof WEIGHTS;

export interface RequestForMatching {
  subjectId: string;
  gradeLevelId: string;
  goalTagIds: string[];
  mode: 'ONLINE' | 'OFFLINE' | 'EITHER';
  wardCode: number | null;
  budgetMin: number;
  budgetMax: number;
  sessionsPerWeek: number;
  sessionMinutes: number;
  preferredSlots: WeeklySlot[];
  tutorGenderPref: 'MALE' | 'FEMALE' | null;
}

export interface TutorForMatching {
  id: string;
  hourlyRate: number;
  yearsExperience: number;
  teachesOnline: boolean;
  teachesOffline: boolean;
  /** Gia sư có nhận dạy tại phường của nhu cầu */
  servesWard: boolean;
  /** Gia sư dạy tại nhà và ở cùng tỉnh/thành với nhu cầu (dù chưa đăng ký phường đó) */
  servesProvince?: boolean;
  /** Lời mời của phụ huynh đang chờ gia sư trả lời */
  pendingInvites?: number;
  /** Các cấp lớp gia sư dạy cho môn của nhu cầu */
  gradeLevelIds: string[];
  goalTagIds: string[];
  availability: WeeklySlot[];
  ratingAvg: number;
  ratingCount: number;
  completedSessions: number;
  verifiedBadges: string[];
  lateCancelCount: number;
  responseRate: number | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null;
}

export interface MatchResult {
  tutorId: string;
  eligible: boolean;
  /** Lý do bị loại (khi eligible = false) */
  rejectReason?: string;
  score: number;
  breakdown: Record<Criterion, number>;
  /** Hệ số giảm hạng do đang có nhiều lời mời chưa trả lời (1 = không giảm) */
  loadFactor: number;
  reasons: string[];
  isNewTutor: boolean;
}

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const BUDGET_TOLERANCE = 0.2;

export function scoreTutor(req: RequestForMatching, t: TutorForMatching, goalNames: Map<string, string> = new Map()): MatchResult {
  const empty = { schedule: 0, budget: 0, experience: 0, reputation: 0, proximity: 0, reliability: 0, verification: 0 };
  const reject = (rejectReason: string): MatchResult => ({
    tutorId: t.id, eligible: false, rejectReason, score: 0, breakdown: empty, loadFactor: 1, reasons: [], isNewTutor: false,
  });

  // ---- Lọc cứng ----
  if (!t.gradeLevelIds.includes(req.gradeLevelId)) return reject('grade');
  const canOnline = t.teachesOnline;
  const atWard = t.teachesOffline && t.servesWard;
  // Không loại gia sư cùng tỉnh chỉ vì chưa đăng ký đúng phường (3.321 phường xã → nguồn cung lúc đầu rất thưa);
  // họ vẫn được xếp sau gia sư nhận dạy đúng phường.
  const nearby = t.teachesOffline && !t.servesWard && !!t.servesProvince;
  const canOffline = atWard || nearby;
  if (req.mode === 'ONLINE' && !canOnline) return reject('mode');
  if (req.mode === 'OFFLINE' && !canOffline) return reject('mode');
  if (req.mode === 'EITHER' && !canOnline && !canOffline) return reject('mode');
  if (t.hourlyRate > req.budgetMax * (1 + BUDGET_TOLERANCE)) return reject('budget');
  if (req.tutorGenderPref && t.gender !== req.tutorGenderPref) return reject('gender');
  const fits = countFittingSessions(t.availability, req.preferredSlots, req.sessionMinutes);
  if (fits === 0) return reject('schedule');

  // ---- Chấm điểm 0..1 ----
  const schedule = clamp(fits / req.sessionsPerWeek);
  const budget = t.hourlyRate <= req.budgetMax ? 1 : clamp(1 - (t.hourlyRate - req.budgetMax) / (req.budgetMax * BUDGET_TOLERANCE));
  const matchedGoals = req.goalTagIds.filter((g) => t.goalTagIds.includes(g));
  const years = clamp(t.yearsExperience / 5);
  const experience = req.goalTagIds.length ? 0.5 * (matchedGoals.length / req.goalTagIds.length) + 0.5 * years : years;
  const bayes = (4.2 * 5 + t.ratingAvg * t.ratingCount) / (5 + t.ratingCount);
  const reputation = 0.7 * clamp((bayes - 3) / 2) + 0.3 * clamp(Math.log(1 + t.completedSessions) / Math.log(101));
  const proximity = req.mode === 'ONLINE' ? 1 : Math.max(
    atWard ? 1 : 0,
    req.mode === 'EITHER' && canOnline ? ONLINE_ONLY_PROXIMITY : 0,
    nearby ? SAME_PROVINCE_PROXIMITY : 0,
  );
  const reliability = (t.responseRate ?? 0.7) * (1 - Math.min(t.lateCancelCount / 10, 0.5));
  const verification = clamp(t.verifiedBadges.length / 2);

  const breakdown = { schedule, budget, experience, reputation, proximity, reliability, verification };
  const base = (Object.keys(WEIGHTS) as Criterion[]).reduce((s, k) => s + WEIGHTS[k] * breakdown[k], 0);
  const loadFactor = 1 - MAX_LOAD_PENALTY * clamp((t.pendingInvites ?? 0) / PENDING_INVITES_SATURATION);
  const score = base * loadFactor;
  const isNewTutor = t.ratingCount === 0 && t.completedSessions < 5;

  // ---- Lý do đề xuất (cho phụ huynh hiểu vì sao) ----
  const reasons: string[] = [];
  reasons.push(fits >= req.sessionsPerWeek
    ? `Lịch rảnh khớp đủ ${req.sessionsPerWeek} buổi/tuần bạn cần`
    : `Lịch rảnh khớp ${fits}/${req.sessionsPerWeek} buổi/tuần bạn cần`);
  if (t.hourlyRate <= req.budgetMax) reasons.push(`Học phí ${formatVnd(t.hourlyRate)}/giờ, trong ngân sách`);
  else reasons.push(`Học phí ${formatVnd(t.hourlyRate)}/giờ, cao hơn ngân sách một chút`);
  if (matchedGoals.length) reasons.push(`Có kinh nghiệm: ${matchedGoals.map((g) => goalNames.get(g) ?? g).join(', ').toLowerCase()}`);
  if (t.yearsExperience > 0) reasons.push(`${t.yearsExperience} năm kinh nghiệm dạy`);
  if (t.ratingCount > 0) reasons.push(`${t.ratingAvg.toFixed(1)}★ từ ${t.ratingCount} đánh giá đã xác thực`);
  else if (isNewTutor) reasons.push('Gia sư mới, hồ sơ đã được Learnly duyệt');
  if (req.mode !== 'ONLINE' && atWard) reasons.push('Nhận dạy tại phường/xã của bạn');
  else if (req.mode === 'OFFLINE' && nearby) reasons.push('Dạy tại nhà trong cùng tỉnh/thành — nên hỏi trước về việc di chuyển tới phường của bạn');
  if (t.verifiedBadges.length >= 2) reasons.push('Đã xác minh danh tính và bằng cấp');

  return { tutorId: t.id, eligible: true, score: Math.round(score * 1000) / 1000, breakdown, loadFactor, reasons, isNewTutor };
}

/**
 * Xếp hạng có đa dạng hóa: dành tối đa `newSlots` vị trí cho gia sư mới có điểm tốt,
 * để phía cung phát triển (người mới cũng có cơ hội nhận lớp).
 */
export function rankWithDiversity(results: MatchResult[], limit = 8, newSlots = 2, minNewScore = 0.55): MatchResult[] {
  const eligible = results.filter((r) => r.eligible).sort((a, b) => b.score - a.score);
  const top = eligible.slice(0, limit);
  const newInTop = top.filter((r) => r.isNewTutor).length;
  const extraNew = eligible
    .slice(limit)
    .filter((r) => r.isNewTutor && r.score >= minNewScore)
    .slice(0, Math.max(0, newSlots - newInTop));
  if (!extraNew.length) return top;
  // Thay các vị trí cuối (không phải gia sư mới) bằng gia sư mới
  const kept = [...top];
  for (const n of extraNew) {
    const idx = kept.map((r) => r.isNewTutor).lastIndexOf(false);
    if (idx < 0) break;
    kept.splice(idx, 1);
    kept.push(n);
  }
  return kept.sort((a, b) => b.score - a.score);
}
