'use client';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Link2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { addDaysIso, DAY_LABELS, fromVnLocal, LABELS, minuteToHHMM, toVnParts, vnDateIso } from '@learnly/shared';
import { TutorNav } from '@/components/pages/tutor-nav';
import { useAuth } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface CalSession {
  id: string; engagementId: string; startsAt: string; endsAt: string; status: string; isTrial: boolean; role: 'tutor' | 'parent';
  subjectName: string; gradeName: string; studentName: string; tutorName: string; mode: string; locationNote: string | null;
}

const statusColor: Record<string, 'blue' | 'green' | 'slate' | 'red' | 'amber'> = {
  SCHEDULED: 'blue', COMPLETED: 'green', CANCELLED: 'slate', NO_SHOW_TUTOR: 'red', NO_SHOW_STUDENT: 'red', DISPUTED: 'amber',
};

/** Thứ Hai đầu tuần (giờ VN) của một ngày. */
function mondayOf(dateIso: string) {
  const dow = toVnParts(fromVnLocal(dateIso, 12 * 60)).dayOfWeek;
  return addDaysIso(dateIso, dow === 0 ? -6 : 1 - dow);
}

function FeedBox() {
  const { data, reload } = useApi<{ url: string | null }>('/calendar/feed');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (path: string) => { setBusy(true); try { await post(path); await reload(); } finally { setBusy(false); } };
  return (
    <div className="card space-y-3 p-5 text-sm">
      <h2 className="flex items-center gap-2 font-semibold"><Link2 className="h-4 w-4" /> Đồng bộ với lịch điện thoại</h2>
      <p className="text-slate-600">Thêm lịch Learnly vào Google Calendar hoặc lịch iPhone — buổi học mới, đổi giờ, hủy buổi tự cập nhật.</p>
      {data?.url ? (
        <>
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-2.5"><span className="truncate">{data.url}</span>
            <button className="tap shrink-0 text-brand-700" aria-label="Sao chép link lịch" onClick={async () => { await navigator.clipboard.writeText(data.url!); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Copy className="h-4 w-4" /></button>
          </div>
          {copied && <p className="text-xs text-emerald-700">Đã sao chép</p>}
          <details className="text-slate-600"><summary className="cursor-pointer font-medium text-slate-800">Hướng dẫn thêm lịch</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li><b>Google Calendar</b> (máy tính): Lịch khác → <i>Từ URL</i> → dán link.</li>
              <li><b>iPhone</b>: Cài đặt → Lịch → Tài khoản → Thêm tài khoản → Khác → <i>Thêm lịch đã đăng ký</i> → dán link.</li>
              <li><b>webcal</b>: <a className="link" href={data.url.replace(/^https?:/, 'webcal:')}>mở trực tiếp bằng ứng dụng lịch</a>.</li>
            </ul>
          </details>
          <p className="text-xs text-slate-500">Ai có link này đều xem được lịch học. Nếu lỡ chia sẻ, hãy tạo link mới.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" loading={busy} onClick={() => run('/calendar/feed/rotate')}>Tạo link mới</Button>
            <Button size="sm" variant="ghost" loading={busy} onClick={() => run('/calendar/feed/disable')}>Tắt</Button>
          </div>
        </>
      ) : <Button loading={busy} onClick={() => run('/calendar/feed/rotate')}>Lấy link lịch</Button>}
    </div>
  );
}

function CalendarPage() {
  const { me } = useAuth();
  const [week, setWeek] = useState(() => mondayOf(vnDateIso(new Date())));
  const from = fromVnLocal(week, 0).toISOString();
  const to = fromVnLocal(addDaysIso(week, 7), 0).toISOString();
  const { data, loading, error } = useApi<CalSession[]>(`/calendar/sessions?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, [week]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysIso(week, i)), [week]);
  const today = vnDateIso(new Date());
  const isTutor = !!me?.roles.includes('TUTOR');
  const scheduled = data?.filter((s) => s.status === 'SCHEDULED').length ?? 0;

  return (
    <Container className="py-8">
      {isTutor && <TutorNav />}
      <PageHeader title={isTutor ? 'Lịch dạy' : 'Lịch học'} subtitle={`Tất cả lớp trong tuần · ${scheduled} buổi sắp diễn ra`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div>
          <div className="mb-4 flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" className="h-10 w-10 !p-0" onClick={() => setWeek(addDaysIso(week, -7))} aria-label="Tuần trước"><ChevronLeft className="h-4 w-4" /></Button>
            <div className="text-center">
              <p className="font-semibold">{week.split('-').reverse().slice(0, 2).join('/')} – {addDaysIso(week, 6).split('-').reverse().slice(0, 2).join('/')}</p>
              {week !== mondayOf(today) && <button className="link text-xs" onClick={() => setWeek(mondayOf(today))}>Về tuần này</button>}
            </div>
            <Button variant="outline" size="sm" className="h-10 w-10 !p-0" onClick={() => setWeek(addDaysIso(week, 7))} aria-label="Tuần sau"><ChevronRight className="h-4 w-4" /></Button>
          </div>
          <Alert>{error?.message}</Alert>
          {loading && !data ? <Spinner /> : (
            <div className="space-y-2">
              {days.map((d) => {
                const items = (data ?? []).filter((s) => vnDateIso(new Date(s.startsAt)) === d);
                const dow = toVnParts(fromVnLocal(d, 12 * 60)).dayOfWeek;
                const label = `${DAY_LABELS[dow]}, ${d.split('-').reverse().slice(0, 2).join('/')}`;
                if (!items.length) {
                  // Ngày trống chỉ là một dòng mảnh để tuần nhìn gọn, buổi học nổi bật.
                  return (
                    <p key={d} className={`flex items-center justify-between rounded-lg px-4 py-2 text-sm ${d === today ? 'bg-brand-50 font-semibold text-brand-900' : 'text-slate-500'}`}>
                      <span>{label}{d === today && ' · Hôm nay'}</span>
                      <span className="text-xs font-normal text-slate-400">Trống</span>
                    </p>
                  );
                }
                return (
                  <section key={d} className={`card overflow-hidden ${d === today ? 'border-brand-300 ring-2 ring-brand-100' : ''}`}>
                    <h2 className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold ${d === today ? 'bg-brand-50 text-brand-900' : 'bg-slate-50 text-slate-700'}`}>
                      <CalendarDays className="h-4 w-4" /> {label}{d === today && ' · Hôm nay'}
                    </h2>
                    {(
                      <ul className="divide-y divide-slate-100">
                        {items.map((s) => {
                          const p = toVnParts(new Date(s.startsAt));
                          const end = toVnParts(new Date(s.endsAt));
                          return (
                            <li key={s.id}>
                              <Link href={`/lop-hoc/${s.engagementId}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50">
                                <span>
                                  <b className="tabular-nums">{minuteToHHMM(p.minuteOfDay)}–{minuteToHHMM(end.minuteOfDay)}</b>{' '}
                                  {s.subjectName} · {s.gradeName}
                                  <span className="block text-sm text-slate-600">{s.role === 'tutor' ? s.studentName : `${s.studentName} · GS ${s.tutorName}`}</span>
                                  <span className="block text-xs text-slate-500">{s.mode === 'ONLINE' ? 'Online' : s.locationNote ?? LABELS.mode[s.mode as keyof typeof LABELS.mode]}</span>
                                </span>
                                <span className="flex gap-1.5">
                                  {s.isTrial && <Badge color="violet">Học thử</Badge>}
                                  <Badge color={statusColor[s.status] ?? 'slate'}>{LABELS.sessionStatus[s.status as keyof typeof LABELS.sessionStatus]}</Badge>
                                </span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
        <aside className="space-y-4"><FeedBox /></aside>
      </div>
    </Container>
  );
}

export default function Page() {
  return <RequireAuth><CalendarPage /></RequireAuth>;
}
