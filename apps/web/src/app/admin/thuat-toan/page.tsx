'use client';
import { useState } from 'react';
import { AdminShell } from '@/components/pages/admin-nav';
import { Alert, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';

interface Funnel { shown: number; invited: number; trials: number; decided: number; continued: number; inviteRate: number | null; trialRate: number | null; continueRate: number | null }
interface Metrics {
  days: number; total: Funnel; byVersion: (Funnel & { version: string })[]; byRank: (Funnel & { label: string })[];
  criteria: { key: string; weight: number; inviteLift: number | null; continueLift: number | null; continuedAvg: number | null; stoppedAvg: number | null }[];
  decidedTrials: number; enoughData: boolean; minDecidedTrials: number;
}

const CRITERIA: Record<string, string> = {
  schedule: 'Khớp lịch', budget: 'Trong ngân sách', experience: 'Kinh nghiệm & mục tiêu', reputation: 'Uy tín (đánh giá, số buổi)',
  proximity: 'Khoảng cách', reliability: 'Độ tin cậy (trả lời, hủy muộn)', verification: 'Giấy tờ đã xác minh',
};
const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const lift = (x: number | null) => (x == null ? '—' : `${x > 0 ? '+' : ''}${x.toFixed(2)}`);

function FunnelRow({ label, f }: { label: string; f: Funnel }) {
  return (
    <tr className="border-t border-slate-100">
      <td className="py-2 pr-4 font-medium">{label}</td>
      <td className="py-2 pr-4 tabular-nums">{f.shown}</td>
      <td className="py-2 pr-4 tabular-nums">{pct(f.inviteRate)} <span className="text-xs text-slate-400">({f.invited})</span></td>
      <td className="py-2 pr-4 tabular-nums">{pct(f.trialRate)} <span className="text-xs text-slate-400">({f.trials})</span></td>
      <td className="py-2 tabular-nums">{pct(f.continueRate)} <span className="text-xs text-slate-400">({f.continued}/{f.decided})</span></td>
    </tr>
  );
}

function FunnelTable({ rows }: { rows: { label: string; f: Funnel }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-slate-500">
          <tr><th className="pb-2 pr-4">Nhóm</th><th className="pb-2 pr-4">Đề xuất</th><th className="pb-2 pr-4">Được mời</th><th className="pb-2 pr-4">Học thử</th><th className="pb-2">Học tiếp sau thử</th></tr>
        </thead>
        <tbody>{rows.map((r) => <FunnelRow key={r.label} label={r.label} f={r.f} />)}</tbody>
      </table>
    </div>
  );
}

function MetricsPage() {
  const [days, setDays] = useState(90);
  const { data, loading } = useApi<Metrics>(`/admin/matching/metrics?days=${days}`);
  return (
    <>
      <PageHeader
        title="Chất lượng thuật toán đề xuất"
        subtitle="Phụ huynh có mời, học thử và học tiếp với gia sư được đề xuất không — cơ sở để chỉnh trọng số bằng số liệu thật."
        actions={<select className="input w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Khoảng thời gian">
          {[30, 90, 180, 365].map((d) => <option key={d} value={d}>{d} ngày qua</option>)}
        </select>}
      />
      {loading && !data ? <Spinner /> : data && (
        <div className="space-y-6">
          {!data.enoughData && (
            <Alert kind="info">
              Mới có {data.decidedTrials}/{data.minDecidedTrials} buổi học thử có kết quả. Dưới ngưỡng này chênh lệch chủ yếu là nhiễu — chưa nên đổi trọng số.
            </Alert>
          )}
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Theo phiên bản thuật toán</h2>
            <FunnelTable rows={[...data.byVersion.map((v) => ({ label: v.version, f: v })), { label: 'Tất cả', f: data.total }]} />
          </section>
          <section className="card p-5">
            <h2 className="mb-1 font-semibold">Theo thứ hạng đề xuất</h2>
            <p className="mb-3 text-sm text-slate-500">Thuật toán tốt thì hạng 1 phải có tỉ lệ được mời và học tiếp cao nhất. Nếu hạng thấp tốt ngang hạng cao, thứ tự chưa phản ánh đúng sở thích phụ huynh.</p>
            <FunnelTable rows={data.byRank.map((b) => ({ label: b.label, f: b }))} />
          </section>
          <section className="card p-5">
            <h2 className="mb-1 font-semibold">Tiêu chí nào thật sự quan trọng</h2>
            <p className="mb-3 text-sm text-slate-500">
              "Chênh lệch" = điểm trung bình của tiêu chí ở nhóm học tiếp trừ nhóm dừng sau học thử (thang 0–1). Tiêu chí có chênh lệch lớn mà trọng số nhỏ → nên tăng trọng số; chênh lệch gần 0 mà trọng số lớn → nên giảm.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="pb-2 pr-4">Tiêu chí</th><th className="pb-2 pr-4">Trọng số</th><th className="pb-2 pr-4">Học tiếp</th><th className="pb-2 pr-4">Dừng</th><th className="pb-2 pr-4">Chênh lệch</th><th className="pb-2">Ảnh hưởng tới việc được mời</th></tr>
                </thead>
                <tbody>
                  {data.criteria.map((c) => (
                    <tr key={c.key} className="border-t border-slate-100">
                      <td className="py-2 pr-4 font-medium">{CRITERIA[c.key] ?? c.key}</td>
                      <td className="py-2 pr-4 tabular-nums">{Math.round(c.weight * 100)}%</td>
                      <td className="py-2 pr-4 tabular-nums">{c.continuedAvg?.toFixed(2) ?? '—'}</td>
                      <td className="py-2 pr-4 tabular-nums">{c.stoppedAvg?.toFixed(2) ?? '—'}</td>
                      <td className={`py-2 pr-4 font-semibold tabular-nums ${(c.continueLift ?? 0) > 0.1 ? 'text-emerald-700' : (c.continueLift ?? 0) < -0.1 ? 'text-rose-700' : ''}`}>{lift(c.continueLift)}</td>
                      <td className="py-2 tabular-nums">{lift(c.inviteLift)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

export default function Page() { return <AdminShell><MetricsPage /></AdminShell>; }
