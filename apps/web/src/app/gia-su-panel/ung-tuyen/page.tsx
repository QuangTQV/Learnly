'use client';
import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { RequestSummary } from '@/components/domain';
import { TutorNav } from '@/components/pages/tutor-nav';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, ButtonLink, Container, Empty, Field, Modal, PageHeader, Spinner, Tabs } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime, formatVnd, timeAgo } from '@/lib/format';
import type { RequestView } from '@/lib/types';

interface App { id: string; origin: string; status: string; message: string | null; inviteMessage: string | null; proposedRate: number | null; tutorConfirmed: boolean; expiresAt: string | null; createdAt: string; conversationId: string | null; engagement: { id: string; status: string } | null; parentName: string; request: RequestView }

function Applications() {
  const { data, loading, reload } = useApi<App[]>('/tutor/applications');
  const [tab, setTab] = useState<'invites' | 'pending' | 'done'>('invites');
  const [confirming, setConfirming] = useState<App | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (loading && !data) return <Spinner />;
  const invites = data?.filter((a) => a.status === 'PENDING' && !a.tutorConfirmed) ?? [];
  const pending = data?.filter((a) => a.status === 'PENDING' && a.tutorConfirmed) ?? [];
  const finished = data?.filter((a) => a.status !== 'PENDING') ?? [];
  const list = { invites, pending, done: finished }[tab];

  const decline = async (a: App) => {
    if (!confirm(a.tutorConfirmed ? 'Rút ứng tuyển này?' : 'Từ chối lời mời này?')) return;
    try { await post(`/applications/${a.id}/tutor-decline`); reload(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Container className="max-w-4xl py-8">
      <PageHeader title="Lời mời & ứng tuyển" />
      <TutorNav />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'invites', label: `Lời mời chờ phản hồi (${invites.length})` },
        { value: 'pending', label: `Chờ phụ huynh chọn (${pending.length})` },
        { value: 'done', label: 'Đã kết thúc' },
      ]} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!list.length ? <Empty title="Không có mục nào" /> : (
        <div className="space-y-4">
          {list.map((a) => (
            <div key={a.id} className="card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <Badge color="brand">{LABELS.applicationOrigin[a.origin as keyof typeof LABELS.applicationOrigin]}</Badge>
                <Badge color={a.status === 'ACCEPTED' ? 'green' : a.status === 'PENDING' ? 'amber' : 'slate'}>{LABELS.applicationStatus[a.status as keyof typeof LABELS.applicationStatus]}</Badge>
                <span className="text-slate-500">Phụ huynh {a.parentName} · {timeAgo(a.createdAt)}</span>
                {a.status === 'PENDING' && !a.tutorConfirmed && a.expiresAt && <span className="text-amber-700">Hạn phản hồi: {formatDateTime(a.expiresAt)}</span>}
              </div>
              <RequestSummary r={a.request} />
              {a.inviteMessage && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm italic text-amber-900">“{a.inviteMessage}”</p>}
              {a.tutorConfirmed && a.proposedRate && <p className="mt-2 text-sm text-slate-600">Bạn đề xuất: <b>{formatVnd(a.proposedRate)}/giờ</b></p>}
              <div className="mt-4 flex flex-wrap justify-end gap-2">
                {a.conversationId && <ButtonLink href={`/tin-nhan?c=${a.conversationId}`} variant="outline" size="sm"><MessageCircle className="h-4 w-4" /> Nhắn tin</ButtonLink>}
                {a.engagement && <ButtonLink href={`/lop-hoc/${a.engagement.id}`} size="sm">Đến lớp học</ButtonLink>}
                {a.status === 'PENDING' && <Button size="sm" variant="ghost" onClick={() => decline(a)}>{a.tutorConfirmed ? 'Rút ứng tuyển' : 'Từ chối'}</Button>}
                {a.status === 'PENDING' && !a.tutorConfirmed && <Button size="sm" onClick={() => setConfirming(a)}>Nhận lời</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {confirming && <ConfirmModal app={confirming} onClose={() => setConfirming(null)} onDone={() => { setConfirming(null); reload(); setTab('pending'); }} />}
    </Container>
  );
}

function ConfirmModal({ app, onClose, onDone }: { app: App; onClose: () => void; onDone: () => void }) {
  const [message, setMessage] = useState('');
  const [rate, setRate] = useState<number | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title="Nhận lời dạy">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Sau khi bạn nhận lời, phụ huynh sẽ chọn giờ học thử trong lịch rảnh của bạn.</p>
        <Alert>{error}</Alert>
        <Field label="Lời nhắn (không bắt buộc)"><textarea className="input min-h-24" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Giới thiệu ngắn và kế hoạch buổi học thử" /></Field>
        <Field label="Học phí đề xuất (để trống = học phí trên hồ sơ)" hint={`Ngân sách phụ huynh: ${formatVnd(app.request.budgetMin)} – ${formatVnd(app.request.budgetMax)}/giờ`}>
          <input className="input" type="number" step={10000} value={rate} onChange={(e) => setRate(e.target.value ? Number(e.target.value) : '')} />
        </Field>
        <Button className="w-full" loading={pending} onClick={async () => {
          setPending(true); setError(null);
          try { await post(`/applications/${app.id}/tutor-confirm`, { message: message || undefined, proposedRate: rate || undefined }); onDone(); } catch (e) { setError((e as Error).message); setPending(false); }
        }}>Xác nhận nhận lời</Button>
      </div>
    </Modal>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Applications /></RequireAuth>; }
