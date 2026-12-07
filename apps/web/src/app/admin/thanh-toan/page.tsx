'use client';
import { useState } from 'react';
import { LABELS, ORDER_STATUSES } from '@learnly/shared';
import { AdminShell, ReasonModal } from '@/components/pages/admin-nav';
import { Alert, Badge, Button, Empty, PageHeader, Spinner, Tabs } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime, formatVnd } from '@/lib/format';
import type { Order } from '@/lib/types';

interface Row extends Order { payer: { fullName: string; phone: string }; refundSuggested: boolean }

function Orders() {
  const [status, setStatus] = useState<string>('PENDING');
  const { data, loading, reload } = useApi<Row[]>(`/admin/orders?status=${status}`);
  const [refund, setRefund] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markPaid = async (o: Row) => {
    const reference = prompt(`Mã giao dịch ngân hàng cho đơn #${o.orderCode} (nội dung "LEARNLY ${o.orderCode}", ${formatVnd(o.amount)}):`);
    if (reference === null) return;
    try { await post(`/admin/orders/${o.id}/mark-paid`, { reference }); reload(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <>
      <PageHeader title="Thanh toán" subtitle="Đối soát chuyển khoản theo nội dung LEARNLY <mã đơn>. Mọi thao tác đều được ghi nhật ký." />
      <Tabs value={status} onChange={setStatus} tabs={[...ORDER_STATUSES.map((s) => ({ value: s, label: LABELS.orderStatus[s] })), { value: '', label: 'Tất cả' }]} />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {loading && !data ? <Spinner /> : !data?.length ? <Empty title="Không có đơn" /> : (
        <div className="card divide-y divide-slate-100">
          {data.map((o) => (
            <div key={o.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">#{o.orderCode} · {formatVnd(o.amount)} <span className="font-normal text-slate-500">· {o.payer.fullName} ({'0' + o.payer.phone.replace(/^\+84/, '')})</span></p>
                <p className="text-sm text-slate-500">Hạn {formatDateTime(o.dueAt)}{o.paidAt ? ` · Đã trả ${formatDateTime(o.paidAt)}` : ''}{o.refundReason ? ` · Hoàn: ${o.refundReason}` : ''}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {o.refundSuggested && <Badge color="violet">Đủ điều kiện hoàn phí</Badge>}
                <Badge color={o.status === 'PAID' ? 'green' : o.status === 'PENDING' ? 'amber' : 'slate'}>{LABELS.orderStatus[o.status as keyof typeof LABELS.orderStatus]}</Badge>
                {o.status === 'PENDING' && <Button size="sm" onClick={() => markPaid(o)}>Xác nhận đã nhận tiền</Button>}
                {o.status === 'PAID' && <Button size="sm" variant="outline" onClick={() => setRefund(o)}>Hoàn tiền</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {refund && <ReasonModal title={`Hoàn tiền đơn #${refund.orderCode}`} onClose={() => setRefund(null)} onSubmit={async (reason) => { try { await post(`/admin/orders/${refund.id}/refund`, { reason }); setRefund(null); reload(); } catch (e) { setError((e as Error).message); } }} />}
    </>
  );
}

export default function Page() { return <AdminShell><Orders /></AdminShell>; }
