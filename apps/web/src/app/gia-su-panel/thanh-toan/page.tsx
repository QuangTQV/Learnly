'use client';
import { Copy, Wallet } from 'lucide-react';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { TutorNav } from '@/components/pages/tutor-nav';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, Empty, Modal, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate, formatDateTime, formatVnd } from '@/lib/format';
import type { Order } from '@/lib/types';

interface Checkout { provider: 'manual' | 'payos'; checkoutUrl?: string; bank?: { bin: string; accountNo: string; accountName: string }; amount?: number; transferContent?: string; qrImageUrl?: string }

function Payments() {
  const { data, loading } = useApi<Order[]>('/orders/mine');
  const [checkout, setCheckout] = useState<{ order: Order; info: Checkout } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const pay = async (o: Order) => {
    setBusy(o.id); setError(null);
    try {
      const info = await post<Checkout>(`/orders/${o.id}/checkout`);
      if (info.provider === 'payos' && info.checkoutUrl) window.location.href = info.checkoutUrl;
      else setCheckout({ order: o, info });
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };

  return (
    <Container className="max-w-4xl py-8">
      <PageHeader title="Phí kết nối Learnly" subtitle="Phí kết nối chỉ phát sinh khi phụ huynh đồng ý học tiếp sau buổi học thử." />
      <TutorNav />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {loading ? <Spinner /> : !data?.length ? (
        <Empty title="Chưa có khoản phí nào" icon={<Wallet className="h-10 w-10" />}>Khi có lớp chính thức bắt đầu, phí kết nối sẽ xuất hiện ở đây.</Empty>
      ) : (
        <div className="card divide-y divide-slate-100">
          {data.map((o) => {
            const overdue = o.status === 'PENDING' && new Date(o.dueAt).getTime() < Date.now();
            return (
              <div key={o.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold">{formatVnd(o.amount)} <span className="font-normal text-slate-500">· Mã đơn #{o.orderCode}</span></p>
                  <p className="text-sm text-slate-600">{o.description}</p>
                  <p className="text-xs text-slate-500">
                    {o.status === 'PENDING' ? <span className={overdue ? 'font-semibold text-rose-600' : ''}>Hạn: {formatDateTime(o.dueAt)}{overdue ? ' (quá hạn — tạm dừng nhận lớp mới)' : ''}</span> : o.paidAt ? `Thanh toán ngày ${formatDate(o.paidAt)}` : ''}
                    {o.refundReason ? ` · Hoàn tiền: ${o.refundReason}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge color={o.status === 'PAID' ? 'green' : o.status === 'PENDING' ? 'amber' : 'slate'}>{LABELS.orderStatus[o.status as keyof typeof LABELS.orderStatus]}</Badge>
                  {o.status === 'PENDING' && <Button size="sm" loading={busy === o.id} onClick={() => pay(o)}>Thanh toán</Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {checkout && <TransferModal order={checkout.order} info={checkout.info} onClose={() => setCheckout(null)} />}
    </Container>
  );
}

function TransferModal({ order, info, onClose }: { order: Order; info: Checkout; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (k: string, v: string) => { navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1500); };
  const row = (label: string, value: string, key: string) => (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
      <div><p className="text-xs text-slate-500">{label}</p><p className="font-semibold">{value}</p></div>
      <button onClick={() => copy(key, value)} className="tap p-1 text-slate-500 hover:text-brand-700" aria-label="Sao chép">{copied === key ? '✓' : <Copy className="h-4 w-4" />}</button>
    </div>
  );
  return (
    <Modal open onClose={onClose} title={`Chuyển khoản phí kết nối #${order.orderCode}`}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">Quét mã QR bằng ứng dụng ngân hàng bất kỳ. <b>Giữ nguyên nội dung chuyển khoản</b> để Learnly đối soát.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {info.qrImageUrl && <img src={info.qrImageUrl} alt="Mã QR chuyển khoản" className="mx-auto w-64 rounded-xl border border-slate-200" />}
        {row('Số tiền', formatVnd(info.amount ?? order.amount), 'amount')}
        {row('Nội dung chuyển khoản', info.transferContent ?? '', 'content')}
        {info.bank && row('Số tài khoản', info.bank.accountNo, 'acc')}
        {info.bank && <p className="text-sm text-slate-600">Chủ tài khoản: <b>{info.bank.accountName}</b></p>}
        <Alert kind="info">Đơn sẽ chuyển sang “Đã thanh toán” sau khi Learnly xác nhận giao dịch (thường trong vài giờ làm việc). Bạn sẽ nhận thông báo.</Alert>
      </div>
    </Modal>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Payments /></RequireAuth>; }
