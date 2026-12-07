'use client';
import Link from 'next/link';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { AdminShell } from '@/components/pages/admin-nav';
import { Alert, Badge, Button, Empty, Field, Modal, PageHeader, Spinner, Stars, Tabs } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime, timeAgo } from '@/lib/format';

interface Cases {
  disputes: { id: string; type: string; description: string; status: string; resolution: string | null; createdAt: string; openedBy: { fullName: string; phone: string }; session: { startsAt: string; status: string; tutorSummary: string | null } | null; engagement: { id: string } }[];
  reports: { id: string; targetType: string; targetId: string; reason: string; details: string | null; status: string; createdAt: string; reporter: { fullName: string }; targetMessage: { body: string; senderId: string } | null }[];
  reviews: { id: string; rating: number; comment: string; createdAt: string; author: { fullName: string }; tutorName: string }[];
}

function CasesPage() {
  const { data, reload } = useApi<Cases>('/admin/cases');
  const [tab, setTab] = useState<'disputes' | 'reports' | 'reviews'>('disputes');
  const [resolving, setResolving] = useState<{ path: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Spinner />;
  const openD = data.disputes.filter((d) => d.status === 'OPEN').length;
  const openR = data.reports.filter((r) => r.status === 'OPEN').length;
  return (
    <>
      <PageHeader title="Khiếu nại & kiểm duyệt" subtitle="Cam kết phản hồi trong 48 giờ." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'disputes', label: `Khiếu nại (${openD})` }, { value: 'reports', label: `Báo cáo vi phạm (${openR})` }, { value: 'reviews', label: `Đánh giá chờ duyệt (${data.reviews.length})` },
      ]} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {tab === 'disputes' && (!data.disputes.length ? <Empty title="Không có khiếu nại" /> : (
        <div className="space-y-3">
          {data.disputes.map((d) => (
            <div key={d.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge color={d.status === 'OPEN' ? 'amber' : 'slate'}>{LABELS.caseStatus[d.status as keyof typeof LABELS.caseStatus]}</Badge>
                <b>{LABELS.disputeType[d.type as keyof typeof LABELS.disputeType]}</b>
                <span className="text-slate-500">· {d.openedBy.fullName} ({'0' + d.openedBy.phone.replace(/^\+84/, '')}) · {timeAgo(d.createdAt)}</span>
                <Link href={`/lop-hoc/${d.engagement.id}`} className="link">Lớp học</Link>
              </div>
              <p className="mt-2 whitespace-pre-line">{d.description}</p>
              {d.session && <p className="mt-1 text-sm text-slate-500">Buổi {formatDateTime(d.session.startsAt)} · {LABELS.sessionStatus[d.session.status as keyof typeof LABELS.sessionStatus]}{d.session.tutorSummary ? ` · Gia sư ghi: “${d.session.tutorSummary}”` : ''}</p>}
              {d.resolution && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm"><b>Kết luận:</b> {d.resolution}</p>}
              {d.status === 'OPEN' && <div className="mt-3"><Button size="sm" onClick={() => setResolving({ path: `/admin/disputes/${d.id}/resolve`, title: 'Xử lý khiếu nại' })}>Xử lý</Button></div>}
            </div>
          ))}
        </div>
      ))}
      {tab === 'reports' && (!data.reports.length ? <Empty title="Không có báo cáo" /> : (
        <div className="space-y-3">
          {data.reports.map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge color={r.status === 'OPEN' ? 'amber' : 'slate'}>{LABELS.caseStatus[r.status as keyof typeof LABELS.caseStatus]}</Badge>
                <b>{r.reason}</b><span className="text-slate-500">· {r.reporter.fullName} · {timeAgo(r.createdAt)} · {r.targetType}</span>
              </div>
              {r.targetMessage && <p className="mt-2 rounded-lg bg-rose-50 p-2 text-sm">Tin nhắn bị báo cáo: “{r.targetMessage.body}”</p>}
              {r.details && <p className="mt-1 text-sm">{r.details}</p>}
              {r.status === 'OPEN' && <div className="mt-3"><Button size="sm" onClick={() => setResolving({ path: `/admin/reports/${r.id}/resolve`, title: 'Xử lý báo cáo' })}>Xử lý</Button></div>}
            </div>
          ))}
        </div>
      ))}
      {tab === 'reviews' && (!data.reviews.length ? <Empty title="Không có đánh giá chờ duyệt" /> : (
        <div className="space-y-3">
          {data.reviews.map((r) => (
            <div key={r.id} className="card p-4">
              <div className="flex items-center gap-2 text-sm"><Stars value={r.rating} /> <span>{r.author.fullName} → {r.tutorName}</span><span className="text-slate-500">· {timeAgo(r.createdAt)}</span></div>
              <p className="mt-2">{r.comment}</p>
              <p className="mt-1 text-xs text-slate-500">Đánh giá thấp vẫn được hiển thị nếu trung thực — chỉ ẩn khi xúc phạm, sai sự thật rõ ràng hoặc lộ thông tin cá nhân.</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" onClick={async () => { try { await post(`/admin/reviews/${r.id}/moderate`, { publish: true }); reload(); } catch (e) { setError((e as Error).message); } }}>Hiển thị</Button>
                <Button size="sm" variant="outline" onClick={async () => { try { await post(`/admin/reviews/${r.id}/moderate`, { publish: false }); reload(); } catch (e) { setError((e as Error).message); } }}>Ẩn</Button>
              </div>
            </div>
          ))}
        </div>
      ))}
      {resolving && <ResolveModal {...resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); reload(); }} />}
    </>
  );
}

function ResolveModal({ path, title, onClose, onDone }: { path: string; title: string; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState<'RESOLVED' | 'REJECTED'>('RESOLVED');
  const [resolution, setResolution] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2">
          {([['RESOLVED', 'Chấp nhận'], ['REJECTED', 'Bác bỏ']] as const).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)} className={`rounded-xl border py-2 text-sm font-medium ${status === v ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>{l}</button>
          ))}
        </div>
        <p className="text-xs text-slate-500">Với khiếu nại “buổi học không diễn ra”: Chấp nhận → ghi nhận gia sư vắng; Bác bỏ → buổi học được tính là đã học.</p>
        <Field label="Kết luận (gửi tới các bên)"><textarea className="input min-h-24" value={resolution} onChange={(e) => setResolution(e.target.value)} /></Field>
        <Button className="w-full" onClick={async () => { try { await post(path, { status, resolution }); onDone(); } catch (e) { setError((e as Error).message); } }}>Xác nhận</Button>
      </div>
    </Modal>
  );
}

export default function Page() { return <AdminShell><CasesPage /></AdminShell>; }
