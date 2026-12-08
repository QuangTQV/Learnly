'use client';
import { Landmark, Receipt } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BANKS, formatPeriod, INVOICE_STATUS_LABELS } from '@learnly/shared';
import { TutorNav } from '@/components/pages/tutor-nav';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, Field, PageHeader, Spinner } from '@/components/ui';
import { put } from '@/lib/api';
import { formatDate, formatVnd } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Bank { bankBin: string; bankAccountNo: string; bankAccountName: string; bankName: string | null; identityVerified: boolean; nameMatches: boolean }
interface Overview {
  bank: Bank | null;
  unbilled: { engagementId: string; studentName: string; subjectName: string; period: string; sessions: number; amount: number }[];
  open: { id: string; number: number; engagementId: string; studentName: string; period: string; total: number; status: keyof typeof INVOICE_STATUS_LABELS; dueAt: string; overdue: boolean }[];
  outstanding: number;
  receivedThisMonth: number;
}

function BankForm({ bank, onSaved }: { bank: Bank | null; onSaved: () => void }) {
  const [f, setF] = useState({ bankBin: bank?.bankBin ?? '', bankAccountNo: bank?.bankAccountNo ?? '', bankAccountName: bank?.bankAccountName ?? '' });
  const [editing, setEditing] = useState(!bank);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => { if (bank) setF({ bankBin: bank.bankBin, bankAccountNo: bank.bankAccountNo, bankAccountName: bank.bankAccountName }); }, [bank]);

  if (!editing && bank) {
    return (
      <div className="card p-5 text-sm">
        <h2 className="flex items-center gap-2 font-semibold"><Landmark className="h-4 w-4" /> Tài khoản nhận học phí</h2>
        <p className="mt-3"><b>{bank.bankName}</b> · {bank.bankAccountNo}</p>
        <p>{bank.bankAccountName}</p>
        <div className="mt-3">
          {bank.nameMatches ? <p className="text-emerald-700">✓ Trùng tên trên CCCD đã xác minh — phụ huynh thấy dấu xác nhận khi chuyển khoản.</p>
            : !bank.identityVerified ? <Alert kind="warning">Bạn chưa xác minh CCCD. Phụ huynh sẽ thấy cảnh báo trên hóa đơn. <Link className="link" href="/gia-su-panel/ho-so">Gửi CCCD để xác minh</Link></Alert>
            : <Alert kind="error">Tên chủ tài khoản không trùng họ tên đã xác minh của bạn. Phụ huynh sẽ được khuyên không chuyển tiền — hãy dùng tài khoản đứng tên chính bạn.</Alert>}
        </div>
        <button className="link mt-3 text-sm" onClick={() => setEditing(true)}>Thay đổi</button>
        <p className="mt-3 text-xs text-slate-500">Hóa đơn đã gửi giữ nguyên tài khoản cũ; hóa đơn mới dùng tài khoản này.</p>
      </div>
    );
  }
  return (
    <div className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Landmark className="h-4 w-4" /> Tài khoản nhận học phí</h2>
      <p className="text-sm text-slate-600">Phụ huynh quét mã VietQR trên hóa đơn để chuyển thẳng vào tài khoản này. Learnly không giữ tiền của bạn.</p>
      <Alert>{error}</Alert>
      <Field label="Ngân hàng">
        <select className="input" value={f.bankBin} onChange={(e) => setF({ ...f, bankBin: e.target.value })}>
          <option value="">Chọn ngân hàng</option>
          {BANKS.map((b) => <option key={b.bin} value={b.bin}>{b.name}</option>)}
        </select>
      </Field>
      <Field label="Số tài khoản"><input className="input" inputMode="numeric" value={f.bankAccountNo} onChange={(e) => setF({ ...f, bankAccountNo: e.target.value.trim() })} /></Field>
      <Field label="Tên chủ tài khoản" hint="Viết đúng như trên thẻ/app ngân hàng"><input className="input uppercase" value={f.bankAccountName} onChange={(e) => setF({ ...f, bankAccountName: e.target.value })} /></Field>
      <Button className="w-full" loading={pending} disabled={!f.bankBin || !f.bankAccountNo || !f.bankAccountName} onClick={async () => {
        setPending(true); setError(null);
        try { await put('/tutor/me/bank', f); setEditing(false); onSaved(); } catch (e) { setError((e as Error).message); } finally { setPending(false); }
      }}>Lưu tài khoản</Button>
    </div>
  );
}

function TuitionPage() {
  const { data, loading, reload } = useApi<Overview>('/tutor/me/tuition');
  if (loading && !data) return <Spinner />;
  if (!data) return null;
  return (
    <Container className="py-8">
      <TutorNav />
      <PageHeader title="Học phí" subtitle="Tổng hợp buổi dạy, gửi hóa đơn và theo dõi tiền về — học phí chuyển thẳng cho bạn qua VietQR." />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4">
            <div className="card p-4"><p className="text-sm text-slate-500">Còn phải thu</p><p className="text-2xl font-bold">{formatVnd(data.outstanding)}</p></div>
            <div className="card p-4"><p className="text-sm text-slate-500">Đã nhận tháng này</p><p className="text-2xl font-bold text-emerald-700">{formatVnd(data.receivedThisMonth)}</p></div>
          </div>

          <section className="card overflow-hidden">
            <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 font-semibold"><Receipt className="h-4 w-4" /> Buổi đã dạy chưa lập hóa đơn</h2>
            {data.unbilled.length ? (
              <ul className="divide-y divide-slate-100">
                {data.unbilled.map((u) => (
                  <li key={`${u.engagementId}-${u.period}`} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                    <span><b>{u.studentName}</b> · {u.subjectName} · {formatPeriod(u.period)}<br /><span className="text-slate-500">{u.sessions} buổi · {formatVnd(u.amount)}</span></span>
                    <Link className="link" href={`/lop-hoc/${u.engagementId}#hoc-phi`}>Lập hóa đơn →</Link>
                  </li>
                ))}
              </ul>
            ) : <p className="p-4 text-sm text-slate-500">Không còn buổi nào chưa tính tiền trong tháng này và tháng trước.</p>}
          </section>

          <section className="card overflow-hidden">
            <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Hóa đơn chờ thanh toán</h2>
            {data.open.length ? (
              <ul className="divide-y divide-slate-100">
                {data.open.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                    <span><b>{i.studentName}</b> · {formatPeriod(i.period)} · {formatVnd(i.total)}<br /><span className="text-slate-500">Hạn {formatDate(i.dueAt)}</span></span>
                    <span className="flex items-center gap-2">
                      {i.overdue && <Badge color="red">Quá hạn</Badge>}
                      <Badge color={i.status === 'PARENT_MARKED_PAID' ? 'blue' : 'amber'}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
                      <Link className="link" href={`/lop-hoc/${i.engagementId}#hoc-phi`}>Xem</Link>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="p-4 text-sm text-slate-500">Không có hóa đơn nào đang chờ.</p>}
          </section>
        </div>
        <aside><BankForm bank={data.bank} onSaved={reload} /></aside>
      </div>
    </Container>
  );
}

export default function Page() {
  return <RequireAuth role="TUTOR"><TuitionPage /></RequireAuth>;
}
