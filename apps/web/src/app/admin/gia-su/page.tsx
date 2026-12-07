'use client';
import Link from 'next/link';
import { useState } from 'react';
import { LABELS, TUTOR_STATUSES } from '@learnly/shared';
import { AdminShell } from '@/components/pages/admin-nav';
import { Badge, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { timeAgo } from '@/lib/format';

interface Row { userId: string; fullName: string; phone: string; status: string; submittedAt: string | null; headline: string; pendingCredentials: number; ratingAvg: number; ratingCount: number; completedSessions: number; lateCancelCount: number }

function List() {
  const [status, setStatus] = useState<string>('PENDING_REVIEW');
  const [q, setQ] = useState('');
  const { data, loading } = useApi<Row[]>(`/admin/tutors?status=${status}&q=${encodeURIComponent(q)}`);
  return (
    <>
      <PageHeader title="Gia sư" actions={<input className="input !w-64" placeholder="Tìm tên hoặc SĐT" value={q} onChange={(e) => setQ(e.target.value)} />} />
      <Tabs value={status} onChange={setStatus} tabs={[...TUTOR_STATUSES.map((s) => ({ value: s, label: LABELS.tutorStatus[s] })), { value: '', label: 'Tất cả' }]} />
      {loading && !data ? <Spinner /> : !data?.length ? <Empty title="Không có hồ sơ" /> : (
        <div className="card divide-y divide-slate-100">
          {data.map((t) => (
            <Link key={t.userId} href={`/admin/gia-su/${t.userId}`} className="flex flex-col gap-1 p-4 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">{t.fullName} <span className="font-normal text-slate-500">· {'0' + t.phone.replace(/^\+84/, '')}</span></p>
                <p className="text-sm text-slate-600">{t.headline || '(chưa có tiêu đề)'}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {t.submittedAt && t.status === 'PENDING_REVIEW' && <span className="text-slate-500">gửi {timeAgo(t.submittedAt)}</span>}
                {t.pendingCredentials > 0 && <Badge color="amber">{t.pendingCredentials} giấy tờ chờ</Badge>}
                {t.lateCancelCount > 2 && <Badge color="red">{t.lateCancelCount} lần hủy muộn</Badge>}
                <Badge>{LABELS.tutorStatus[t.status as keyof typeof LABELS.tutorStatus]}</Badge>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export default function Page() { return <AdminShell><List /></AdminShell>; }
