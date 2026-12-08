/**
 * Việt Nam dùng UTC+7 cố định (không có giờ mùa hè), nên phép quy đổi là cộng/trừ 7 giờ.
 * Lịch tuần (lịch rảnh, lịch định kỳ) lưu theo giờ VN: dayOfWeek 0=CN..6=T7, phút trong ngày.
 */
export const VN_OFFSET_MINUTES = 7 * 60;

export const DAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
export const DAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export interface WeeklySlot {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

/** Lấy ngày/giờ theo giờ VN từ một thời điểm. */
export function toVnParts(date: Date) {
  const shifted = new Date(date.getTime() + VN_OFFSET_MINUTES * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(),
    minuteOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** Tạo thời điểm từ ngày (YYYY-MM-DD) và phút trong ngày theo giờ VN. */
export function fromVnLocal(dateIso: string, minuteOfDay: number): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, minuteOfDay) - VN_OFFSET_MINUTES * 60_000);
}

/** Ngày (YYYY-MM-DD) theo giờ VN. */
export function vnDateIso(date: Date): string {
  const p = toVnParts(date);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function minuteToHHMM(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function hhmmToMinute(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Số phút hai tập khung giờ tuần giao nhau. */
export function overlapMinutes(a: WeeklySlot[], b: WeeklySlot[]): number {
  let total = 0;
  for (const x of a) {
    for (const y of b) {
      if (x.dayOfWeek !== y.dayOfWeek) continue;
      const start = Math.max(x.startMinute, y.startMinute);
      const end = Math.min(x.endMinute, y.endMinute);
      if (end > start) total += end - start;
    }
  }
  return total;
}

/**
 * Đếm số buổi (mỗi buổi `duration` phút) có thể xếp vào phần giao giữa hai lịch,
 * tối đa 1 buổi mỗi ngày (thực tế gia sư không dạy cùng học sinh 2 lần/ngày).
 */
export function countFittingSessions(a: WeeklySlot[], b: WeeklySlot[], duration: number): number {
  let days = 0;
  for (let dow = 0; dow < 7; dow++) {
    const fits = a.some((x) =>
      x.dayOfWeek === dow &&
      b.some((y) => y.dayOfWeek === dow &&
        Math.min(x.endMinute, y.endMinute) - Math.max(x.startMinute, y.startMinute) >= duration),
    );
    if (fits) days++;
  }
  return days;
}

/**
 * Lịch rảnh còn lại sau khi trừ các khung đã có lớp cố định (cùng thứ, giao nhau thì cắt bỏ phần giao).
 * Dùng cho xếp hạng: gia sư khai rảnh tối T2–T6 nhưng đã kín lớp thì không còn được coi là "khớp lịch".
 */
export function subtractBusy(slots: WeeklySlot[], busy: { dayOfWeek: number; startMinute: number; endMinute: number }[]): WeeklySlot[] {
  const out: WeeklySlot[] = [];
  for (const slot of slots) {
    let pieces = [{ start: slot.startMinute, end: slot.endMinute }];
    for (const b of busy) {
      if (b.dayOfWeek !== slot.dayOfWeek) continue;
      pieces = pieces.flatMap((p) => {
        if (b.endMinute <= p.start || b.startMinute >= p.end) return [p];
        return [{ start: p.start, end: b.startMinute }, { start: b.endMinute, end: p.end }].filter((x) => x.end > x.start);
      });
    }
    for (const p of pieces) out.push({ dayOfWeek: slot.dayOfWeek, startMinute: p.start, endMinute: p.end });
  }
  return out;
}

export function formatSlot(s: WeeklySlot): string {
  return `${DAY_SHORT[s.dayOfWeek]} ${minuteToHHMM(s.startMinute)}–${minuteToHHMM(s.endMinute)}`;
}
