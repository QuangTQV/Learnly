'use client';
import { Inbox, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { RequestSummary } from '@/components/domain';
import { TutorNav } from '@/components/pages/tutor-nav';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, Empty, Field, Modal, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatVnd, timeAgo } from '@/lib/format';
import type { RequestView } from '@/lib/types';

interface FeedItem extends RequestView { applicants: number; matchScore: number; matchReasons: string[] }

function Feed() {
  const { data, loading, error, reload } = useApi<FeedItem[]>('/tutor/requests/feed');
  const [applying, setApplying] = useState<FeedItem | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return (
    <Container className="max-w-4xl py-8">
      <PageHeader title="Lớp phù hợp với bạn" subtitle="Chỉ hiển thị yêu cầu khớp môn, cấp lớp, lịch rảnh, khu vực và mức học phí của bạn." />
      <TutorNav />
      {done && <div className="mb-4"><Alert kind="success">{done}</Alert></div>}
      {loading && !data ? <Spinner /> : error ? <Alert>{error.message}</Alert> : !data?.length ? (
        <Empty title="Chưa có lớp mới phù hợp" icon={<Inbox className="h-10 w-10" />}>
          Learnly sẽ thông báo ngay khi có yêu cầu khớp với bạn. Mở thêm lịch rảnh, khu vực hoặc cấp lớp để nhận nhiều lớp hơn.
        </Empty>
      ) : (
        <div className="space-y-4">
          {data.map((r) => (
            <div key={r.id} className="card p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                <span>{timeAgo(r.createdAt)}</span>
                <span className="inline-flex items-center gap-1"><Users className="h-4 w-4" /> {r.applicants} gia sư đã ứng tuyển/được mời</span>
                <Badge color="brand"><Sparkles className="h-3 w-3" /> Độ phù hợp {Math.round(r.matchScore * 100)}%</Badge>
              </div>
              <RequestSummary r={r} />
              <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-emerald-700">{r.matchReasons.slice(0, 3).map((x) => <li key={x}>✓ {x}</li>)}</ul>
              <div className="mt-4 flex justify-end"><Button onClick={() => setApplying(r)}>Ứng tuyển</Button></div>
            </div>
          ))}
        </div>
      )}
      {applying && <ApplyModal r={applying} onClose={() => setApplying(null)} onDone={() => { setApplying(null); setDone('Đã gửi ứng tuyển! Phụ huynh sẽ nhận thông báo và có thể nhắn tin với bạn.'); reload(); }} />}
    </Container>
  );
}

function ApplyModal({ r, onClose, onDone }: { r: FeedItem; onClose: () => void; onDone: () => void }) {
  const [message, setMessage] = useState('');
  const [rate, setRate] = useState(Math.min(r.budgetMax, Math.max(r.budgetMin, 150_000)));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Ứng tuyển: ${r.subjectName} · ${r.gradeName}`}>
      <div className="space-y-4">
        <Alert>{error}</Alert>
        <Field label="Lời nhắn cho phụ huynh" hint="Nêu kinh nghiệm liên quan và cách bạn sẽ giúp học sinh đạt mục tiêu. Lời nhắn cụ thể có tỷ lệ được chọn cao hơn nhiều.">
          <textarea className="input min-h-32" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="VD: Em đã kèm 5 bạn lớp 9 ôn thi vào 10, buổi đầu em sẽ kiểm tra đầu vào để lên lộ trình phù hợp…" />
        </Field>
        <Field label="Học phí đề xuất (đ/giờ)" hint={`Ngân sách phụ huynh: ${formatVnd(r.budgetMin)} – ${formatVnd(r.budgetMax)}/giờ`}>
          <input className="input" type="number" step={10000} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
        </Field>
        <Button className="w-full" loading={pending} onClick={async () => {
          setPending(true); setError(null);
          try { await post(`/tutor/requests/${r.id}/apply`, { message, proposedRate: rate }); onDone(); } catch (e) { setError((e as Error).message); setPending(false); }
        }}>Gửi ứng tuyển</Button>
      </div>
    </Modal>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Feed /></RequireAuth>; }
