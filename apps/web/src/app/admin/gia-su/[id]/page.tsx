'use client';
import { ExternalLink } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { LABELS, WeeklySlot } from '@learnly/shared';
import { SlotList } from '@/components/domain';
import { AdminShell, ReasonModal } from '@/components/pages/admin-nav';
import { Alert, Avatar, Badge, Button, ButtonLink, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate, formatVnd } from '@/lib/format';

interface Detail {
  userId: string; slug: string; fullName: string; avatarUrl: string | null; status: string; reviewNote: string | null;
  headline: string; bio: string; tutorType: string; educationSummary: string; yearsExperience: number; hourlyRate: number;
  teachesOnline: boolean; teachesOffline: boolean; gender: string | null; birthYear: number | null;
  availability: WeeklySlot[]; subjectsText: string[]; provinceName: string | null; wardNames: string[];
  checklist: { key: string; label: string; done: boolean }[];
  user: { phone: string; email: string | null; createdAt: string; status: string };
  credentials: { id: string; type: string; title: string; issuer: string | null; issuedYear: number | null; score: string | null; status: string; rejectReason: string | null; files: { id: string; mimeType: string; purged: boolean }[] }[];
}

function Review() {
  const { id } = useParams<{ id: string }>();
  const { data: t, reload } = useApi<Detail>(`/admin/tutors/${id}`);
  const [error, setError] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<null | { title: string; path: string; body: (r: string) => object }>(null);
  if (!t) return <Spinner />;
  const act = async (path: string, body: object = {}) => {
    setError(null);
    try { await post(path, body); await reload(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <>
      <PageHeader title={t.fullName} subtitle={<><Badge>{LABELS.tutorStatus[t.status as keyof typeof LABELS.tutorStatus]}</Badge> · {'0' + t.user.phone.replace(/^\+84/, '')} · tham gia {formatDate(t.user.createdAt)}</>}
        actions={<>
          {t.status === 'APPROVED' && <ButtonLink href={`/gia-su/${t.slug}`} variant="outline"><ExternalLink className="h-4 w-4" /> Hồ sơ công khai</ButtonLink>}
          {['PENDING_REVIEW', 'REJECTED', 'SUSPENDED'].includes(t.status) && <Button onClick={() => act(`/admin/tutors/${id}/approve`)}>{t.status === 'SUSPENDED' ? 'Mở lại hồ sơ' : 'Duyệt hồ sơ'}</Button>}
          {t.status === 'PENDING_REVIEW' && <Button variant="outline" onClick={() => setReasonFor({ title: 'Yêu cầu bổ sung hồ sơ', path: `/admin/tutors/${id}/reject`, body: (reason) => ({ reason }) })}>Yêu cầu bổ sung</Button>}
          {t.status === 'APPROVED' && <Button variant="danger" onClick={() => setReasonFor({ title: 'Tạm khóa hồ sơ', path: `/admin/tutors/${id}/suspend`, body: (reason) => ({ reason }) })}>Tạm khóa</Button>}
        </>} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {t.reviewNote && <div className="mb-4"><Alert kind="warning">Ghi chú gần nhất: {t.reviewNote}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card space-y-3 p-5">
          <div className="flex items-center gap-4"><Avatar url={t.avatarUrl} name={t.fullName} size={80} /><div><p className="font-semibold">{t.headline}</p><p className="text-sm text-slate-600">{LABELS.tutorType[t.tutorType as keyof typeof LABELS.tutorType]} · {t.educationSummary}</p></div></div>
          <p className="whitespace-pre-line text-sm text-slate-700">{t.bio}</p>
          <p className="text-sm">Học phí: <b>{formatVnd(t.hourlyRate)}/giờ</b> · {t.yearsExperience} năm KN · {[t.teachesOnline && 'Online', t.teachesOffline && 'Tại nhà'].filter(Boolean).join(', ')}</p>
          <p className="text-sm">Khu vực: {t.provinceName} {t.wardNames.length ? `— ${t.wardNames.join(', ')}` : ''}</p>
          <div className="flex flex-wrap gap-1">{t.subjectsText.map((s) => <Badge key={s}>{s}</Badge>)}</div>
          <SlotList slots={t.availability} />
          <ul className="text-sm">{t.checklist.map((c) => <li key={c.key}>{c.done ? '✅' : '⬜'} {c.label}</li>)}</ul>
        </div>
        <div className="space-y-4">
          <Alert kind="info">Mỗi lần mở ảnh giấy tờ đều được ghi vào nhật ký kiểm toán. Đối chiếu tên, ảnh chân dung với ảnh đại diện, và thông tin học vấn.</Alert>
          {t.credentials.map((c) => (
            <div key={c.id} className="card p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{c.title} <span className="text-sm font-normal text-slate-500">· {LABELS.credentialType[c.type as keyof typeof LABELS.credentialType]}</span></p>
                <Badge color={c.status === 'VERIFIED' ? 'green' : c.status === 'REJECTED' ? 'red' : 'amber'}>{LABELS.credentialStatus[c.status as keyof typeof LABELS.credentialStatus]}</Badge>
              </div>
              <p className="text-sm text-slate-600">{[c.issuer, c.issuedYear, c.score].filter(Boolean).join(' · ')}</p>
              {c.rejectReason && <p className="text-sm text-rose-600">{c.rejectReason}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {c.files.map((f, i) => f.purged ? <Badge key={f.id}>Ảnh đã xóa theo chính sách lưu trữ</Badge> : (
                  <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="link text-sm">Xem file {i + 1} ({f.mimeType.split('/')[1]})</a>
                ))}
              </div>
              {c.status === 'PENDING' && (
                <div className="mt-3 flex gap-2">
                  <Button size="sm" onClick={() => act(`/admin/credentials/${c.id}/review`, { verdict: 'VERIFIED' })}>Xác minh</Button>
                  <Button size="sm" variant="outline" onClick={() => setReasonFor({ title: `Từ chối: ${c.title}`, path: `/admin/credentials/${c.id}/review`, body: (reason) => ({ verdict: 'REJECTED', reason }) })}>Từ chối</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {reasonFor && <ReasonModal title={reasonFor.title} onClose={() => setReasonFor(null)} onSubmit={async (r) => { await act(reasonFor.path, reasonFor.body(r)); setReasonFor(null); }} />}
    </>
  );
}

export default function Page() { return <AdminShell><Review /></AdminShell>; }
