'use client';
import { Check, Copy, Share2, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DAY_LABELS, describeInviteFee, LABELS, LEARNING_MODES, minuteToHHMM, vnDateIso } from '@learnly/shared';
import { TutorNav } from '@/components/pages/tutor-nav';
import { useCatalog } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, Empty, Field, PageHeader } from '@/components/ui';
import { post } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Invite { id: string; code: string; url: string; studentName: string; subjectName: string; gradeName: string; status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED'; engagementId: string | null; createdAt: string; expiresAt: string }

const statusLabel = { PENDING: ['Chờ phụ huynh nhận', 'amber'], ACCEPTED: ['Đã vào lớp', 'green'], REVOKED: ['Đã thu hồi', 'slate'], EXPIRED: ['Hết hạn', 'slate'] } as const;
const times = Array.from({ length: 33 }, (_, i) => 6 * 60 + i * 30);
const order = [1, 2, 3, 4, 5, 6, 0];

function shareText(i: { url: string; studentName: string }) {
  return `Chào anh/chị, em mời anh/chị theo dõi việc học của ${i.studentName.split(' ').pop()} trên Learnly: lịch học, nhận xét sau mỗi buổi và học phí hằng tháng. Anh/chị bấm vào link để vào lớp (miễn phí): ${i.url}`;
}

function ShareButtons({ invite }: { invite: { url: string; studentName: string } }) {
  const [copied, setCopied] = useState(false);
  const text = shareText(invite);
  return (
    <div className="flex flex-wrap gap-2">
      {typeof navigator !== 'undefined' && 'share' in navigator && (
        <Button size="sm" onClick={() => navigator.share({ text }).catch(() => undefined)}><Share2 className="h-4 w-4" /> Gửi qua Zalo / tin nhắn</Button>
      )}
      <Button size="sm" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
        {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Đã sao chép' : 'Sao chép lời mời'}
      </Button>
    </div>
  );
}

function InviteForm({ onCreated }: { onCreated: (i: { url: string; studentName: string }) => void }) {
  const catalog = useCatalog();
  const [f, setF] = useState({ studentName: '', subjectId: '', gradeLevelId: '', mode: 'OFFLINE', hourlyRate: '', sessionMinutes: 90, startDate: vnDateIso(new Date()), locationNote: '', message: '' });
  const [days, setDays] = useState<Record<number, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const rate = Number(f.hourlyRate.replace(/\D/g, '')) || 0;

  const submit = async () => {
    setPending(true); setError(null);
    try {
      const r = await post<{ url: string }>('/tutor/me/invites', {
        ...f, hourlyRate: rate, locationNote: f.locationNote || null, message: f.message || null,
        schedule: Object.entries(days).map(([d, m]) => ({ dayOfWeek: Number(d), startMinute: m })),
      });
      onCreated({ url: r.url, studentName: f.studentName });
      setF({ ...f, studentName: '', locationNote: '', message: '' });
      setDays({});
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };

  return (
    <div className="card space-y-4 p-5">
      <h2 className="font-semibold">Thông tin lớp</h2>
      <Alert>{error}</Alert>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tên học sinh"><input className="input" value={f.studentName} onChange={(e) => setF({ ...f, studentName: e.target.value })} placeholder="Nguyễn Gia Bảo" /></Field>
        <Field label="Hình thức">
          <select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
            {LEARNING_MODES.map((m) => <option key={m} value={m}>{LABELS.mode[m]}</option>)}
          </select>
        </Field>
        <Field label="Môn">
          <select className="input" value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>
            <option value="">Chọn môn</option>
            {catalog?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Lớp">
          <select className="input" value={f.gradeLevelId} onChange={(e) => setF({ ...f, gradeLevelId: e.target.value })}>
            <option value="">Chọn lớp</option>
            {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </Field>
        <Field label="Học phí (đ/giờ)" hint={rate >= 50_000 ? describeInviteFee(rate, f.sessionMinutes) : 'Theo thỏa thuận hiện tại với phụ huynh'}>
          <input className="input" inputMode="numeric" value={f.hourlyRate} onChange={(e) => setF({ ...f, hourlyRate: e.target.value })} placeholder="200000" />
        </Field>
        <Field label="Thời lượng mỗi buổi">
          <select className="input" value={f.sessionMinutes} onChange={(e) => setF({ ...f, sessionMinutes: Number(e.target.value) })}>
            {[60, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}
          </select>
        </Field>
      </div>
      <Field label="Lịch học cố định hằng tuần">
        <div className="space-y-1.5">
          {order.map((d) => (
            <div key={d} className="flex items-center gap-3">
              <label className="flex w-28 items-center gap-2 text-sm">
                <input type="checkbox" checked={d in days} onChange={(ev) => { const n = { ...days }; if (ev.target.checked) n[d] = 18 * 60; else delete n[d]; setDays(n); }} /> {DAY_LABELS[d]}
              </label>
              {d in days && (
                <select className="input !w-auto !py-1.5" aria-label={`Giờ bắt đầu ${DAY_LABELS[d]}`} value={days[d]} onChange={(ev) => setDays({ ...days, [d]: Number(ev.target.value) })}>
                  {times.map((t) => <option key={t} value={t}>{minuteToHHMM(t)}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Áp dụng lịch từ ngày"><input type="date" className="input" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
        <Field label="Địa điểm / cách học (không bắt buộc)"><input className="input" value={f.locationNote} onChange={(e) => setF({ ...f, locationNote: e.target.value })} placeholder="Nhà riêng, hoặc link Google Meet" /></Field>
      </div>
      <Field label="Lời nhắn cho phụ huynh (không bắt buộc)"><textarea className="input min-h-16" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
      <Button className="w-full" size="lg" loading={pending} disabled={!f.studentName || !f.subjectId || !f.gradeLevelId || rate < 50_000 || !Object.keys(days).length} onClick={submit}>
        <UserPlus className="h-4 w-4" /> Tạo link mời
      </Button>
    </div>
  );
}

function InvitePage() {
  const { data, reload } = useApi<Invite[]>('/tutor/me/invites');
  const [created, setCreated] = useState<{ url: string; studentName: string } | null>(null);
  return (
    <Container className="py-8">
      <TutorNav />
      <PageHeader title="Mời học sinh đang dạy" subtitle="Đưa học sinh hiện có của bạn vào Learnly — miễn phí, không thu phí kết nối." />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {created && (
            <div className="card space-y-3 border-brand-200 bg-brand-50 p-5">
              <p className="font-semibold text-brand-900">Đã tạo link mời cho {created.studentName}. Gửi cho phụ huynh qua Zalo:</p>
              <p className="break-all rounded-lg bg-white p-2.5 text-sm">{created.url}</p>
              <ShareButtons invite={created} />
            </div>
          )}
          <InviteForm onCreated={(i) => { setCreated(i); reload(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </div>
        <aside className="space-y-4">
          <div className="card space-y-2 p-5 text-sm text-slate-700">
            <h3 className="font-semibold text-slate-900">Bạn được gì?</h3>
            <p>✓ Lịch dạy mọi lớp ở một nơi, đồng bộ Google Calendar</p>
            <p>✓ Nhắc lịch tự động cho cả bạn và phụ huynh</p>
            <p>✓ Học phí cuối tháng tự tổng hợp, phụ huynh quét VietQR chuyển thẳng cho bạn</p>
            <p>✓ Nhận xét buổi học, báo cáo tiến bộ, phiếu bài tập bằng AI</p>
            <p className="pt-1 text-xs text-slate-500">Lớp tự mời không tính vào đánh giá và số liệu công khai trên hồ sơ của bạn.</p>
          </div>
          <div className="card overflow-hidden">
            <h3 className="border-b border-slate-100 px-4 py-3 font-semibold">Lời mời đã gửi</h3>
            {!data?.length ? <Empty title="Chưa có lời mời" /> : (
              <ul className="divide-y divide-slate-100">
                {data.map((i) => (
                  <li key={i.id} className="space-y-2 p-4 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{i.studentName}</span>
                      <Badge color={statusLabel[i.status][1]}>{statusLabel[i.status][0]}</Badge>
                    </div>
                    <p className="text-slate-500">{i.subjectName} · {i.gradeName} · tạo {formatDate(i.createdAt)}</p>
                    {i.status === 'PENDING' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <ShareButtons invite={i} />
                        <button className="text-xs text-rose-600 hover:underline" onClick={async () => { if (confirm('Thu hồi lời mời này?')) { await post(`/tutor/me/invites/${i.id}/revoke`); reload(); } }}>Thu hồi</button>
                      </div>
                    )}
                    {i.engagementId && <Link className="link" href={`/lop-hoc/${i.engagementId}`}>Vào lớp học →</Link>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </Container>
  );
}

export default function Page() {
  return <RequireAuth role="TUTOR"><InvitePage /></RequireAuth>;
}
