'use client';
import { BadgeCheck, Clock, MapPin, Monitor, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { DAY_LABELS, DAY_SHORT, LABELS, minuteToHHMM, WeeklySlot } from '@learnly/shared';
import { api } from '@/lib/api';
import { budgetText, formatDayLong, formatVnd, slotsText } from '@/lib/format';
import type { RequestView, TutorCardData } from '@/lib/types';
import { useCatalog } from './providers';
import { Avatar, Badge, Spinner, Stars } from './ui';

export function VerifiedBadges({ badges }: { badges: string[] }) {
  if (!badges.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {badges.map((b) => (
        <span key={b} className="chip bg-emerald-50 text-emerald-700">
          <BadgeCheck className="h-3.5 w-3.5" /> {LABELS.credentialType[b as keyof typeof LABELS.credentialType] ?? b}
        </span>
      ))}
    </div>
  );
}

export function TutorCard({ t, children }: { t: TutorCardData; children?: React.ReactNode }) {
  return (
    <div className="card flex flex-col p-5 transition hover:border-brand-200 hover:shadow-md">
      <Link href={`/gia-su/${t.slug}`} className="flex gap-4">
        <Avatar url={t.avatarUrl} name={t.fullName} size={64} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <h3 className="truncate text-lg font-semibold text-slate-900">{t.fullName}</h3>
            {t.ratingCount > 0 ? <Stars value={t.ratingAvg} count={t.ratingCount} /> : <Badge color="brand">Gia sư mới</Badge>}
          </div>
          <p className="line-clamp-2 text-[15px] text-slate-600">{t.headline}</p>
          <p className="mt-1 text-sm text-slate-500">{LABELS.tutorType[t.tutorType as keyof typeof LABELS.tutorType]} · {t.educationSummary}</p>
        </div>
      </Link>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {t.subjects.slice(0, 4).map((s) => <Badge key={s}>{s}</Badge>)}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
        {t.teachesOnline && <span className="inline-flex items-center gap-1"><Monitor className="h-4 w-4" /> Online</span>}
        {t.teachesOffline && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" /> Tại nhà{t.provinceName ? ` · ${t.provinceName.replace(/^(Thành phố|Tỉnh) /, '')}` : ''}</span>}
        {t.yearsExperience > 0 && <span>{t.yearsExperience} năm KN</span>}
        {t.completedSessions > 0 && <span>{t.completedSessions} buổi đã dạy</span>}
      </div>
      <div className="mt-3"><VerifiedBadges badges={t.verifiedBadges} /></div>
      <div className="mt-4 flex items-end justify-between gap-3 border-t border-slate-100 pt-4">
        <div>
          <span className="text-xl font-bold text-slate-900">{formatVnd(t.hourlyRate)}</span>
          <span className="text-sm text-slate-500">/giờ</span>
        </div>
        {children}
      </div>
    </div>
  );
}

const TIME_OPTIONS = Array.from({ length: 35 }, (_, i) => 6 * 60 + i * 30); // 06:00 → 23:00

function TimeSelect({ value, onChange, min }: { value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <select className="input !w-auto !py-1.5" value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {TIME_OPTIONS.filter((m) => min === undefined || m > min).map((m) => <option key={m} value={m}>{minuteToHHMM(m)}</option>)}
    </select>
  );
}

const PRESETS: { label: string; days: number[]; start: number; end: number }[] = [
  { label: 'Tối T2–T6 (18:00–21:00)', days: [1, 2, 3, 4, 5], start: 1080, end: 1260 },
  { label: 'Cuối tuần sáng (8:00–11:30)', days: [6, 0], start: 480, end: 690 },
  { label: 'Cuối tuần chiều (14:00–17:30)', days: [6, 0], start: 840, end: 1050 },
];

/** Chọn khung giờ trong tuần (lịch rảnh gia sư / khung giờ mong muốn của phụ huynh). */
export function WeeklySlotEditor({ value, onChange }: { value: WeeklySlot[]; onChange: (v: WeeklySlot[]) => void }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const update = (idx: number, patch: Partial<WeeklySlot>) => onChange(value.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  const addPreset = (p: (typeof PRESETS)[number]) => {
    const next = [...value];
    for (const d of p.days) if (!next.some((s) => s.dayOfWeek === d && s.startMinute < p.end && s.endMinute > p.start)) next.push({ dayOfWeek: d, startMinute: p.start, endMinute: p.end });
    onChange(next);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => addPreset(p)} className="chip border border-brand-200 bg-brand-50 py-1 text-brand-800 hover:bg-brand-100">
            <Plus className="h-3.5 w-3.5" /> {p.label}
          </button>
        ))}
      </div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {order.map((d) => {
          const items = value.map((s, i) => ({ s, i })).filter((x) => x.s.dayOfWeek === d);
          return (
            <div key={d} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
              <div className="w-24 shrink-0 text-sm font-medium text-slate-700">{DAY_LABELS[d]}</div>
              <div className="flex flex-1 flex-wrap items-center gap-2">
                {items.length === 0 && <span className="text-sm text-slate-400">Không rảnh</span>}
                {items.map(({ s, i }) => (
                  <div key={i} className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1">
                    <TimeSelect value={s.startMinute} onChange={(v) => update(i, { startMinute: v, endMinute: Math.max(s.endMinute, v + 30) })} />
                    <span className="text-slate-400">–</span>
                    <TimeSelect value={s.endMinute} min={s.startMinute} onChange={(v) => update(i, { endMinute: v })} />
                    <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="tap p-1 text-slate-400 hover:text-rose-600" aria-label="Xóa"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                <button type="button" onClick={() => onChange([...value, { dayOfWeek: d, startMinute: 1080, endMinute: 1260 }])} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-brand-700 hover:bg-brand-50">
                  <Plus className="h-4 w-4" /> Thêm
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function useWards(provinceCode: number | null | undefined) {
  const [wards, setWards] = useState<{ code: number; name: string }[]>([]);
  useEffect(() => {
    if (!provinceCode) { setWards([]); return; }
    api<{ code: number; name: string }[]>(`/catalog/provinces/${provinceCode}/wards`).then(setWards).catch(() => setWards([]));
  }, [provinceCode]);
  return wards;
}

export function ProvinceSelect({ value, onChange, placeholder = 'Chọn tỉnh/thành' }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string }) {
  const catalog = useCatalog();
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{placeholder}</option>
      {catalog?.provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
    </select>
  );
}

export function WardSelect({ provinceCode, value, onChange, placeholder = 'Chọn phường/xã' }: { provinceCode: number | null; value: number | null; onChange: (v: number | null) => void; placeholder?: string }) {
  const wards = useWards(provinceCode);
  return (
    <select className="input" value={value ?? ''} disabled={!provinceCode} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">{placeholder}</option>
      {wards.map((w) => <option key={w.code} value={w.code}>{w.name}</option>)}
    </select>
  );
}

/** Chọn nhiều phường/xã (khu vực dạy tại nhà của gia sư). */
export function WardMultiSelect({ provinceCode, value, onChange }: { provinceCode: number | null; value: number[]; onChange: (v: number[]) => void }) {
  const wards = useWards(provinceCode);
  const [q, setQ] = useState('');
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  const filtered = useMemo(() => wards.filter((w) => norm(w.name).includes(norm(q))), [wards, q]);
  const selected = new Set(value);
  if (!provinceCode) return <p className="text-sm text-slate-500">Chọn tỉnh/thành ở phần thông tin trước.</p>;
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {wards.filter((w) => selected.has(w.code)).map((w) => (
          <button key={w.code} type="button" onClick={() => onChange(value.filter((c) => c !== w.code))} className="chip bg-brand-100 py-1 text-brand-800 hover:bg-rose-100 hover:text-rose-700">
            {w.name} ×
          </button>
        ))}
      </div>
      <input className="input" placeholder="Tìm phường/xã…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-slate-200">
        {filtered.map((w) => (
          <label key={w.code} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50">
            <input type="checkbox" checked={selected.has(w.code)} onChange={(e) => onChange(e.target.checked ? [...value, w.code] : value.filter((c) => c !== w.code))} />
            {w.name}
          </label>
        ))}
      </div>
    </div>
  );
}

export function RequestSummary({ r, showDescription = true }: { r: RequestView; showDescription?: boolean }) {
  return (
    <div className="space-y-2 text-[15px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold text-slate-900">{r.subjectName} · {r.gradeName}</span>
        <Badge color="blue">{LABELS.mode[r.mode]}</Badge>
        {r.goals.map((g) => <Badge key={g} color="violet">{g}</Badge>)}
      </div>
      {showDescription && r.description && <p className="whitespace-pre-line text-slate-700">{r.description}</p>}
      <div className="grid gap-x-6 gap-y-1 text-sm text-slate-600 sm:grid-cols-2">
        <p>💰 Ngân sách: <b className="text-slate-800">{budgetText(r.budgetMin, r.budgetMax)}</b></p>
        <p><Clock className="mr-1 inline h-4 w-4" />{r.sessionsPerWeek} buổi/tuần × {r.sessionMinutes} phút</p>
        {r.mode !== 'ONLINE' && <p><MapPin className="mr-1 inline h-4 w-4" />{[r.wardName, r.provinceName].filter(Boolean).join(', ')}</p>}
        <p>🗓 {slotsText(r.preferredSlots)}</p>
      </div>
    </div>
  );
}

/** Chọn thời điểm học thử từ các khung giờ trống thật của gia sư. */
export function FreeSlotPicker({ tutorId, duration, value, onChange }: { tutorId: string; duration: number; value: string | null; onChange: (iso: string) => void }) {
  const [slots, setSlots] = useState<{ date: string; startsAt: string; startMinute: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ date: string; startsAt: string; startMinute: number }[]>(`/tutors/${tutorId}/free-slots?duration=${duration}`)
      .then(setSlots).catch((e) => setError(e.message));
  }, [tutorId, duration]);
  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!slots) return <Spinner label="Đang tải lịch trống…" />;
  if (!slots.length) return <p className="text-sm text-slate-500">Gia sư chưa có khung giờ trống trong 2 tuần tới. Hãy nhắn tin để thống nhất thời gian.</p>;
  const byDate = slots.reduce<Record<string, typeof slots>>((acc, s) => { (acc[s.date] ??= []).push(s); return acc; }, {});
  return (
    <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
      {Object.entries(byDate).map(([date, items]) => (
        <div key={date}>
          <p className="mb-1.5 text-sm font-semibold text-slate-700">{formatDayLong(items[0].startsAt)}</p>
          <div className="flex flex-wrap gap-1.5">
            {items.map((s) => (
              <button key={s.startsAt} type="button" aria-pressed={value === s.startsAt} aria-label={`${formatDayLong(s.startsAt)} lúc ${minuteToHHMM(s.startMinute)}`} onClick={() => onChange(s.startsAt)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${value === s.startsAt ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-200 bg-white hover:border-brand-500'}`}>
                {minuteToHHMM(s.startMinute)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SlotList({ slots }: { slots: WeeklySlot[] }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="grid grid-cols-7 gap-1 text-center text-xs">
      {order.map((d) => {
        const items = slots.filter((s) => s.dayOfWeek === d);
        return (
          <div key={d} className={`rounded-lg p-1.5 ${items.length ? 'bg-brand-50 text-brand-800' : 'bg-slate-50 text-slate-400'}`}>
            <div className="font-semibold">{DAY_SHORT[d]}</div>
            {items.map((s, i) => <div key={i} className="mt-0.5 leading-tight">{minuteToHHMM(s.startMinute)}<br />{minuteToHHMM(s.endMinute)}</div>)}
            {!items.length && <div className="mt-0.5">—</div>}
          </div>
        );
      })}
    </div>
  );
}
