'use client';
import Link from 'next/link';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { AdminShell } from '@/components/pages/admin-nav';
import { Badge, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatVnd, timeAgo } from '@/lib/format';

interface Row { id: string; status: string; createdAt: string; subjectName: string; gradeName: string; mode: string; provinceName: string | null; confirmedApplications: number; parentName: string; parentPhone: string; budgetMax: number }

function List() {
  const [filter, setFilter] = useState<'help' | 'open' | 'all'>('help');
  const { data, loading } = useApi<Row[]>(`/admin/requests?filter=${filter}`);
  return (
    <>
      <PageHeader title="Ghép lớp" subtitle="Yêu cầu sau 24 giờ vẫn có dưới 3 gia sư sẵn sàng cần được hỗ trợ ghép tay." />
      <Tabs value={filter} onChange={setFilter} tabs={[{ value: 'help', label: 'Cần hỗ trợ' }, { value: 'open', label: 'Đang mở' }, { value: 'all', label: 'Tất cả' }]} />
      {loading && !data ? <Spinner /> : !data?.length ? <Empty title="Không có yêu cầu nào" /> : (
        <div className="card divide-y divide-slate-100">
          {data.map((r) => (
            <Link key={r.id} href={`/admin/yeu-cau/${r.id}`} className="flex flex-col gap-1 p-4 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">{r.subjectName} · {r.gradeName} <span className="font-normal text-slate-500">· {LABELS.mode[r.mode as keyof typeof LABELS.mode]}{r.provinceName ? ` · ${r.provinceName}` : ''}</span></p>
                <p className="text-sm text-slate-600">{r.parentName} · {'0' + r.parentPhone.replace(/^\+84/, '')} · tối đa {formatVnd(r.budgetMax)}/giờ · {timeAgo(r.createdAt)}</p>
              </div>
              <div className="flex gap-2"><Badge color={r.confirmedApplications ? 'green' : 'red'}>{r.confirmedApplications} sẵn sàng</Badge><Badge>{LABELS.requestStatus[r.status as keyof typeof LABELS.requestStatus]}</Badge></div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

export default function Page() { return <AdminShell><List /></AdminShell>; }
