import { DAY_LABELS, DAY_SHORT, formatVnd, minuteToHHMM, toVnParts, WeeklySlot } from '@learnly/shared';

export { formatVnd };

export function formatDateTime(iso: string | Date) {
  const p = toVnParts(new Date(iso));
  return `${minuteToHHMM(p.minuteOfDay)} · ${DAY_SHORT[p.dayOfWeek]} ${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}`;
}

export function formatDate(iso: string | Date) {
  const p = toVnParts(new Date(iso));
  return `${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year}`;
}

export function formatDayLong(iso: string | Date) {
  const p = toVnParts(new Date(iso));
  return `${DAY_LABELS[p.dayOfWeek]}, ${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}`;
}

export function timeAgo(iso: string | Date) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} ngày trước`;
  return formatDate(iso);
}

export function slotsText(slots: WeeklySlot[]) {
  return slots
    .slice()
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute)
    .map((s) => `${DAY_SHORT[s.dayOfWeek]} ${minuteToHHMM(s.startMinute)}–${minuteToHHMM(s.endMinute)}`)
    .join(', ');
}

export function budgetText(min: number, max: number) {
  return min === max ? `${formatVnd(max)}/giờ` : `${formatVnd(min)} – ${formatVnd(max)}/giờ`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts[parts.length - 1]?.[0] ?? '?').toUpperCase();
}
