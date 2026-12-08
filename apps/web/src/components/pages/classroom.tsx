'use client';
import { Camera, Check, Copy, FileText, Receipt, Wallet } from 'lucide-react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import {
  BILLING_REASON_LABELS, formatPeriod, HOMEWORK_STATUS_LABELS, INVOICE_STATUS_LABELS, vnDateIso,
} from '@learnly/shared';
import { post, uploadFile } from '@/lib/api';
import { formatDate, formatDateTime, formatVnd } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { Alert, Badge, Button, Field, Modal } from '../ui';

// =============================== Học phí ===============================

interface InvoiceItem { sessionId: string; startsAt: string; minutes: number; reason: keyof typeof BILLING_REASON_LABELS; amount: number }
interface Invoice {
  id: string; number: number; period: string; status: keyof typeof INVOICE_STATUS_LABELS; items: InvoiceItem[];
  sessionsAmount: number; adjustment: number; adjustmentNote: string | null; total: number; note: string | null;
  dueAt: string; createdAt: string; parentMarkedPaidAt: string | null; paidAt: string | null; overdue: boolean;
  bank: { bin: string; name: string; accountNo: string; accountName: string }; transferNote: string; qr: string | null;
  payee: { identityVerified: boolean; nameMatches: boolean };
  canMarkPaid: boolean; canConfirm: boolean; canVoid: boolean; canReport: boolean;
}
interface Draft { period: string; hourlyRate: number; items: (InvoiceItem & { suggested: boolean })[]; scheduledNotYetHeld: number; bank: { bankName: string } | null }

const statusColor = { SENT: 'amber', PARENT_MARKED_PAID: 'blue', PAID: 'green', VOID: 'slate' } as const;

function CopyText({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="tap inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-brand-700 hover:bg-brand-50" aria-label={`Sao chép ${label}`}
      onClick={async () => { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

/** Mã VietQR (tạo trên máy, không gửi dữ liệu ra ngoài). Nhấn giữ để lưu ảnh trên điện thoại. */
export function VietQrImage({ payload, size = 220 }: { payload: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { QRCode.toDataURL(payload, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then(setSrc); }, [payload, size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={size} height={size} alt="Mã VietQR chuyển khoản học phí" className="rounded-lg border border-slate-200 bg-white p-1" /> : <div style={{ width: size, height: size }} className="animate-pulse rounded-lg bg-slate-100" />;
}

/** Đối chiếu người nhận tiền trước khi chuyển khoản. */
function PayeeNotice({ payee, isTutor }: { payee: Invoice['payee']; isTutor: boolean }) {
  if (payee.nameMatches) return <p className="text-sm text-emerald-700">✓ Tên chủ tài khoản trùng tên trên CCCD đã được Learnly xác minh.</p>;
  if (!payee.identityVerified) {
    return <Alert kind="warning">{isTutor ? 'Bạn chưa xác minh CCCD trên Learnly — phụ huynh sẽ thấy cảnh báo này. Hãy gửi CCCD để được xác minh.' : 'Gia sư chưa xác minh CCCD trên Learnly. Hãy xác nhận số tài khoản trực tiếp với gia sư trước khi chuyển khoản.'}</Alert>;
  }
  return <Alert kind="error">{isTutor ? 'Tên chủ tài khoản không trùng họ tên đã xác minh của bạn — phụ huynh sẽ thấy cảnh báo. Hãy dùng tài khoản đứng tên chính bạn.' : 'Tên chủ tài khoản KHÔNG trùng họ tên đã xác minh của gia sư. Đừng chuyển tiền — hãy hỏi lại gia sư hoặc bấm "Báo hóa đơn sai / nghi lừa đảo".'}</Alert>;
}

function ReportInvoiceModal({ inv, onClose }: { inv: Invoice; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Báo hóa đơn học phí ${formatPeriod(inv.period)}`}>
      {done ? (
        <div className="space-y-4"><Alert kind="success">Learnly đã nhận phản ánh và sẽ liên hệ trong vòng 48 giờ. Trong lúc chờ, bạn chưa nên chuyển khoản.</Alert><Button className="w-full" onClick={onClose}>Đóng</Button></div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Ví dụ: tính sai số buổi, tính buổi con đã báo nghỉ, tài khoản nhận tiền không phải của gia sư, bị yêu cầu chuyển thêm tiền ngoài hóa đơn…</p>
          <Alert>{error}</Alert>
          <Field label="Vấn đề bạn gặp"><textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button className="w-full" loading={pending} disabled={reason.trim().length < 5} onClick={async () => {
            setPending(true); setError(null);
            try { await post(`/invoices/${inv.id}/report`, { reason }); setDone(true); } catch (e) { setError((e as Error).message); } finally { setPending(false); }
          }}>Gửi cho Learnly</Button>
        </div>
      )}
    </Modal>
  );
}

function InvoiceCard({ inv, isTutor, onChanged }: { inv: Invoice; isTutor: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(inv.status === 'SENT' || inv.status === 'PARENT_MARKED_PAID');
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (key: string, path: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(key); setError(null);
    try { await post(path); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <div className="rounded-xl border border-slate-200">
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="font-medium">Học phí {formatPeriod(inv.period)} · <b>{formatVnd(inv.total)}</b></span>
        <span className="flex items-center gap-2">
          {inv.overdue && <Badge color="red">Quá hạn</Badge>}
          <Badge color={statusColor[inv.status]}>{INVOICE_STATUS_LABELS[inv.status]}</Badge>
        </span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-slate-100 p-4 text-sm">
          <Alert>{error}</Alert>
          <table className="w-full">
            <tbody className="divide-y divide-slate-100">
              {inv.items.map((i) => (
                <tr key={i.sessionId}>
                  <td className="py-1.5">{formatDateTime(i.startsAt)} <span className="text-slate-500">· {i.minutes} phút</span>{i.reason !== 'COMPLETED' && <span className="ml-1 text-amber-700">({BILLING_REASON_LABELS[i.reason]})</span>}</td>
                  <td className="py-1.5 text-right">{formatVnd(i.amount)}</td>
                </tr>
              ))}
              {inv.adjustment !== 0 && <tr><td className="py-1.5">Điều chỉnh: {inv.adjustmentNote}</td><td className="py-1.5 text-right">{inv.adjustment > 0 ? '+' : ''}{formatVnd(inv.adjustment)}</td></tr>}
              <tr className="font-semibold"><td className="py-2">Tổng cộng ({inv.items.length} buổi)</td><td className="py-2 text-right">{formatVnd(inv.total)}</td></tr>
            </tbody>
          </table>
          {inv.note && <p className="rounded-lg bg-slate-50 p-2.5">{inv.note}</p>}

          {inv.qr && <PayeeNotice payee={inv.payee} isTutor={isTutor} />}
          {inv.qr && (
            <div className="flex flex-col gap-4 rounded-xl bg-brand-50/60 p-4 sm:flex-row sm:items-center">
              <VietQrImage payload={inv.qr} />
              <div className="space-y-1.5">
                <p className="font-semibold text-brand-900">Quét mã bằng app ngân hàng bất kỳ</p>
                <p>Ngân hàng: <b>{inv.bank.name}</b></p>
                <p>Số tài khoản: <b>{inv.bank.accountNo}</b> <CopyText value={inv.bank.accountNo} label="số tài khoản" /></p>
                <p>Chủ tài khoản: <b>{inv.bank.accountName}</b></p>
                <p>Số tiền: <b>{formatVnd(inv.total)}</b> <CopyText value={String(inv.total)} label="số tiền" /></p>
                <p>Nội dung: <b>{inv.transferNote}</b> <CopyText value={inv.transferNote} label="nội dung chuyển khoản" /></p>
                <p className="text-xs text-slate-500">Tiền chuyển thẳng vào tài khoản của gia sư. Hạn thanh toán: {formatDate(inv.dueAt)}.</p>
              </div>
            </div>
          )}
          {inv.status === 'PARENT_MARKED_PAID' && <p className="text-blue-800">Phụ huynh báo đã chuyển khoản lúc {formatDateTime(inv.parentMarkedPaidAt!)}.{inv.canConfirm && ' Hãy kiểm tra tài khoản rồi xác nhận.'}</p>}
          {inv.status === 'PAID' && <p className="text-emerald-700">✓ Gia sư đã xác nhận nhận tiền ngày {formatDate(inv.paidAt!)}.</p>}

          <div className="flex flex-wrap gap-2">
            {inv.canMarkPaid && <Button loading={busy === 'mark'} onClick={() => act('mark', `/invoices/${inv.id}/mark-paid`)}><Wallet className="h-4 w-4" /> Tôi đã chuyển khoản</Button>}
            {inv.canConfirm && <Button loading={busy === 'confirm'} onClick={() => act('confirm', `/invoices/${inv.id}/confirm`, `Xác nhận bạn đã nhận ${formatVnd(inv.total)}?`)}><Check className="h-4 w-4" /> Đã nhận tiền</Button>}
            {inv.canVoid && <Button variant="ghost" className="text-rose-600" loading={busy === 'void'} onClick={() => act('void', `/invoices/${inv.id}/void`, 'Hủy hóa đơn này? Phụ huynh sẽ được thông báo.')}>Hủy hóa đơn</Button>}
            {inv.canReport && <Button variant="ghost" onClick={() => setReporting(true)}>Báo hóa đơn sai / nghi lừa đảo</Button>}
          </div>
          {reporting && <ReportInvoiceModal inv={inv} onClose={() => setReporting(false)} />}
        </div>
      )}
    </div>
  );
}

function recentPeriods(n = 4) {
  const now = vnDateIso(new Date()).slice(0, 7);
  const out = [now];
  let [y, m] = now.split('-').map(Number);
  while (out.length < n) { m -= 1; if (!m) { m = 12; y -= 1; } out.push(`${y}-${String(m).padStart(2, '0')}`); }
  return out;
}

function CreateInvoiceModal({ engagementId, onClose, onDone }: { engagementId: string; onClose: () => void; onDone: () => void }) {
  const periods = useMemo(() => recentPeriods(), []);
  const [period, setPeriod] = useState(() => (new Date().getDate() <= 10 ? periods[1] : periods[0]));
  const draft = useApi<Draft>(`/engagements/${engagementId}/invoices/draft?period=${period}`, [period]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adjustment, setAdjustment] = useState('');
  const [adjustmentNote, setAdjustmentNote] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => { if (draft.data) setPicked(new Set(draft.data.items.filter((i) => i.suggested).map((i) => i.sessionId))); }, [draft.data]);
  const items = draft.data?.items ?? [];
  const adj = Number(adjustment.replace(/[^\d-]/g, '')) || 0;
  const total = items.filter((i) => picked.has(i.sessionId)).reduce((n, i) => n + i.amount, 0) + adj;

  const submit = async () => {
    setPending(true); setError(null);
    try {
      await post(`/engagements/${engagementId}/invoices`, { period, sessionIds: [...picked], adjustment: adj, adjustmentNote: adjustmentNote || null, note: note || null });
      onClose(); onDone();
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };

  return (
    <Modal open onClose={onClose} title="Lập hóa đơn học phí" wide>
      <div className="space-y-4">
        <Field label="Kỳ thu">
          <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => <option key={p} value={p}>{formatPeriod(p)}</option>)}
          </select>
        </Field>
        <Alert>{error ?? draft.error?.message}</Alert>
        {draft.data && !draft.data.bank && (
          <Alert kind="warning">Bạn chưa khai báo tài khoản nhận học phí. <Link className="link" href="/gia-su-panel/hoc-phi">Cập nhật ngay</Link> để phụ huynh quét VietQR chuyển khoản.</Alert>
        )}
        {draft.loading ? <p className="text-sm text-slate-500">Đang tổng hợp buổi học…</p> : items.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Không có buổi nào cần tính tiền trong {formatPeriod(period)} (buổi đã ghi nhận và chưa nằm trong hóa đơn khác).</p>
        ) : (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 text-sm font-medium">Các buổi tính tiền ({formatVnd(draft.data!.hourlyRate)}/giờ)</legend>
            {items.map((i) => (
              <label key={i.sessionId} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <input type="checkbox" checked={picked.has(i.sessionId)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(i.sessionId); else n.delete(i.sessionId); setPicked(n); }} />
                  {formatDateTime(i.startsAt)} · {i.minutes} phút
                  {i.reason !== 'COMPLETED' && <Badge color="amber">{BILLING_REASON_LABELS[i.reason]}</Badge>}
                </span>
                <span>{formatVnd(i.amount)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {draft.data && draft.data.scheduledNotYetHeld > 0 && <p className="text-xs text-slate-500">Còn {draft.data.scheduledNotYetHeld} buổi trong kỳ chưa diễn ra hoặc chưa ghi nhận — hãy ghi nhận buổi học trước để được tính.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Điều chỉnh (đ, không bắt buộc)" hint="Số âm để giảm, VD -50000"><input className="input" inputMode="numeric" value={adjustment} onChange={(e) => setAdjustment(e.target.value)} /></Field>
          <Field label="Lý do điều chỉnh"><input className="input" value={adjustmentNote} onChange={(e) => setAdjustmentNote(e.target.value)} placeholder="VD: Tiền tài liệu tháng này" /></Field>
        </div>
        <Field label="Lời nhắn cho phụ huynh (không bắt buộc)"><textarea className="input min-h-16" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3"><span>Tổng cộng</span><b className="text-lg">{formatVnd(Math.max(total, 0))}</b></div>
        <Button className="w-full" size="lg" loading={pending} disabled={total <= 0 || !draft.data?.bank} onClick={submit}><Receipt className="h-4 w-4" /> Gửi hóa đơn cho phụ huynh</Button>
      </div>
    </Modal>
  );
}

export function TuitionSection({ engagementId, isTutor, canBill }: { engagementId: string; isTutor: boolean; canBill: boolean }) {
  const { data, reload } = useApi<Invoice[]>(`/engagements/${engagementId}/invoices`);
  const [creating, setCreating] = useState(false);
  if (!data) return null;
  if (!isTutor && !data.length) return null;
  return (
    <section id="hoc-phi" className="card scroll-mt-24 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4" /> Học phí</h2>
        {isTutor && canBill && <Button size="sm" onClick={() => setCreating(true)}>Lập hóa đơn</Button>}
      </div>
      <div className="space-y-3 p-4">
        {data.length ? data.map((inv) => <InvoiceCard key={inv.id} inv={inv} isTutor={isTutor} onChanged={reload} />) : (
          <p className="text-sm text-slate-500">Cuối tháng, Learnly tự tổng hợp các buổi đã dạy. Bạn chỉ cần kiểm tra và gửi — phụ huynh quét mã VietQR để chuyển thẳng vào tài khoản của bạn.</p>
        )}
      </div>
      {creating && <CreateInvoiceModal engagementId={engagementId} onClose={() => setCreating(false)} onDone={reload} />}
    </section>
  );
}

// =============================== Bài tập về nhà ===============================

interface Submission {
  id: string; status: keyof typeof HOMEWORK_STATUS_LABELS; note: string | null; feedback: string | null; score: number | null;
  reviewedAt: string | null; createdAt: string; submittedByName: string;
  session: { id: string; startsAt: string; homework: string | null } | null;
  worksheet: { id: string; title: string } | null;
  files: { id: string; url: string; mimeType: string }[];
}
interface Assignable { sessions: { id: string; startsAt: string; homework: string }[]; worksheets: { id: string; title: string }[] }

function SubmitHomeworkModal({ engagementId, onClose, onDone }: { engagementId: string; onClose: () => void; onDone: () => void }) {
  const { data } = useApi<Assignable>(`/engagements/${engagementId}/homework/assignable`);
  const [target, setTarget] = useState('');
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [note, setNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!data || target) return;
    if (data.sessions[0]) setTarget(`s:${data.sessions[0].id}`);
    else if (data.worksheets[0]) setTarget(`w:${data.worksheets[0].id}`);
  }, [data, target]);

  const onPick = async (list: FileList | null) => {
    if (!list) return;
    setUploading(true); setError(null);
    try {
      for (const f of Array.from(list).slice(0, 6 - files.length)) {
        const up = await uploadFile(f, 'HOMEWORK');
        setFiles((x) => [...x, { id: up.id, name: f.name }]);
      }
    } catch (e) { setError((e as Error).message); } finally { setUploading(false); }
  };

  const submit = async () => {
    setPending(true); setError(null);
    try {
      await post(`/engagements/${engagementId}/homework`, {
        sessionId: target.startsWith('s:') ? target.slice(2) : null, generationId: target.startsWith('w:') ? target.slice(2) : null,
        note: note || null, fileIds: files.map((f) => f.id),
      });
      onClose(); onDone();
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };

  return (
    <Modal open onClose={onClose} title="Nộp bài tập về nhà">
      <div className="space-y-4">
        <Alert>{error}</Alert>
        <Field label="Bài tập">
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Bài tập khác</option>
            {data?.sessions.map((s) => <option key={s.id} value={`s:${s.id}`}>Buổi {formatDate(s.startsAt)}: {s.homework.slice(0, 60)}</option>)}
            {data?.worksheets.map((w) => <option key={w.id} value={`w:${w.id}`}>Phiếu: {w.title}</option>)}
          </select>
        </Field>
        <Field label="Ảnh bài làm (tối đa 6 ảnh hoặc PDF)">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-5 text-sm text-slate-600 hover:border-brand-500">
            <Camera className="h-5 w-5" /> {uploading ? 'Đang tải lên…' : 'Chụp hoặc chọn ảnh'}
            <input type="file" accept="image/*,application/pdf" capture="environment" multiple className="sr-only" disabled={uploading || files.length >= 6} onChange={(e) => onPick(e.target.files)} />
          </label>
          {files.length > 0 && <ul className="mt-2 space-y-1 text-sm">{files.map((f) => <li key={f.id} className="flex justify-between"><span className="truncate">✓ {f.name}</span><button type="button" className="text-rose-600" onClick={() => setFiles(files.filter((x) => x.id !== f.id))}>Bỏ</button></li>)}</ul>}
        </Field>
        <Field label="Ghi chú cho gia sư (không bắt buộc)"><textarea className="input min-h-16" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Câu 5 con chưa làm được" /></Field>
        <Button className="w-full" loading={pending} disabled={!files.length || uploading} onClick={submit}>Nộp bài</Button>
      </div>
    </Modal>
  );
}

function ReviewHomeworkModal({ sub, onClose, onDone }: { sub: Submission; onClose: () => void; onDone: () => void }) {
  const [feedback, setFeedback] = useState(sub.feedback ?? '');
  const [score, setScore] = useState(sub.score?.toString() ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Chấm bài" wide>
      <div className="space-y-4">
        <Alert>{error}</Alert>
        {sub.note && <p className="rounded-lg bg-slate-50 p-2.5 text-sm"><b>Ghi chú của học sinh:</b> {sub.note}</p>}
        <HomeworkFiles files={sub.files} large />
        <Field label="Nhận xét"><textarea className="input min-h-28" value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Câu nào đúng, sai ở đâu, cần ôn lại gì…" /></Field>
        <Field label="Điểm (0–10, không bắt buộc)"><input className="input !w-28" inputMode="numeric" value={score} onChange={(e) => setScore(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
        <Button className="w-full" loading={pending} onClick={async () => {
          setPending(true); setError(null);
          try { await post(`/homework/${sub.id}/review`, { feedback, score: score === '' ? null : Number(score) }); onClose(); onDone(); } catch (e) { setError((e as Error).message); } finally { setPending(false); }
        }}>Gửi nhận xét</Button>
      </div>
    </Modal>
  );
}

function HomeworkFiles({ files, large }: { files: Submission['files']; large?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => f.mimeType === 'application/pdf' ? (
        <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"><FileText className="h-4 w-4" /> Bài làm (PDF)</a>
      ) : (
        <a key={f.id} href={f.url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={f.url} alt="Ảnh bài làm" className={`${large ? 'h-48' : 'h-20'} rounded-lg border border-slate-200 object-cover`} />
        </a>
      ))}
    </div>
  );
}

export function HomeworkSection({ engagementId, isTutor, live }: { engagementId: string; isTutor: boolean; live: boolean }) {
  const { data, reload } = useApi<Submission[]>(`/engagements/${engagementId}/homework`);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState<Submission | null>(null);
  if (!data) return null;
  if (isTutor && !data.length) return null;
  return (
    <section id="bai-tap" className="card scroll-mt-24 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold"><Camera className="h-4 w-4" /> Bài tập đã nộp</h2>
        {!isTutor && live && <Button size="sm" onClick={() => setSubmitting(true)}>Nộp bài</Button>}
      </div>
      {data.length ? (
        <div className="divide-y divide-slate-100">
          {data.map((s) => (
            <div key={s.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{s.session ? `Bài về nhà buổi ${formatDate(s.session.startsAt)}` : s.worksheet ? s.worksheet.title : 'Bài tập'} <span className="font-normal text-slate-500">· nộp {formatDateTime(s.createdAt)}</span></span>
                <span className="flex items-center gap-2">
                  {s.score != null && <Badge color="brand">{s.score}/10</Badge>}
                  <Badge color={s.status === 'REVIEWED' ? 'green' : 'amber'}>{HOMEWORK_STATUS_LABELS[s.status]}</Badge>
                </span>
              </div>
              {s.note && <p className="text-slate-600">“{s.note}”</p>}
              <HomeworkFiles files={s.files} />
              {s.feedback && <p className="rounded-lg bg-emerald-50 p-2.5"><b>Nhận xét của gia sư:</b> {s.feedback}</p>}
              {isTutor && <Button size="sm" variant={s.status === 'REVIEWED' ? 'ghost' : 'secondary'} onClick={() => setReviewing(s)}>{s.status === 'REVIEWED' ? 'Sửa nhận xét' : 'Chấm bài'}</Button>}
            </div>
          ))}
        </div>
      ) : <p className="p-4 text-sm text-slate-500">Chụp ảnh bài làm và nộp tại đây — gia sư sẽ chấm, nhận xét và bạn nhận được thông báo.</p>}
      {submitting && <SubmitHomeworkModal engagementId={engagementId} onClose={() => setSubmitting(false)} onDone={reload} />}
      {reviewing && <ReviewHomeworkModal sub={reviewing} onClose={() => setReviewing(null)} onDone={reload} />}
    </section>
  );
}
