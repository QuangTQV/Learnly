import { addDaysIso, fromVnLocal } from '@learnly/shared';

export interface ScheduleRule {
  dayOfWeek: number;
  startMinute: number;
  durationMinutes: number;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null;
}

/** Sinh các buổi học cụ thể từ lịch định kỳ trong khoảng [fromDate, toDate] (giờ VN). */
export function generateOccurrences(rules: ScheduleRule[], fromDate: string, toDate: string) {
  const out: { startsAt: Date; endsAt: Date }[] = [];
  for (let d = fromDate; d <= toDate; d = addDaysIso(d, 1)) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    for (const r of rules) {
      if (r.dayOfWeek !== dow || d < r.effectiveFrom || (r.effectiveTo && d > r.effectiveTo)) continue;
      const startsAt = fromVnLocal(d, r.startMinute);
      out.push({ startsAt, endsAt: new Date(startsAt.getTime() + r.durationMinutes * 60_000) });
    }
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** Hủy trong vòng N giờ trước buổi học bị tính là hủy muộn (ảnh hưởng chỉ số tin cậy). */
export const LATE_CANCEL_HOURS = 12;
export const AUTO_CONFIRM_HOURS = 48;
export const GENERATE_WEEKS_AHEAD = 4;
