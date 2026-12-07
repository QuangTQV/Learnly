'use client';
import Link from 'next/link';
import { AdminShell } from '@/components/pages/admin-nav';
import { PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatDate, formatVnd } from '@/lib/format';

interface Overview {
  queues: Record<'pendingTutors' | 'needHelp' | 'openDisputes' | 'openReports' | 'overdueOrders' | 'pendingReviews' | 'stuckSessions', number>;
  northStar: { completedThisWeek: number; weekly: { week: string; count: number }[] };
  funnel30d: { requests: number; gotConfirmedTutor: number; trialBooked: number; becameActive: number; trialToActiveRate: number | null };
  supply: { approvedTutors: number; newTutors30: number; tutorsEverActivated: number; avgReviewHours: number | null };
  activeEngagements: number;
  revenue30d: number;
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function OverviewPage() {
  const { data } = useApi<Overview>('/admin/overview');
  if (!data) return <Spinner />;
  const q = data.queues;
  const queues = [
    ['Hồ sơ chờ duyệt', q.pendingTutors, '/admin/gia-su'], ['Yêu cầu cần ghép tay', q.needHelp, '/admin/yeu-cau'],
    ['Khiếu nại mở', q.openDisputes, '/admin/khieu-nai'], ['Báo cáo vi phạm', q.openReports, '/admin/khieu-nai'],
    ['Đánh giá chờ kiểm duyệt', q.pendingReviews, '/admin/khieu-nai'], ['Phí quá hạn', q.overdueOrders, '/admin/thanh-toan'],
    ['Buổi học bị treo >72h', q.stuckSessions, '/admin/khieu-nai'],
  ] as const;
  const max = Math.max(1, ...data.northStar.weekly.map((w) => w.count));
  const f = data.funnel30d;
  return (
    <>
      <PageHeader title="Tổng quan vận hành" />
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Việc cần làm</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {queues.map(([label, n, href]) => (
          <Link key={label} href={href} className={`card p-4 hover:border-brand-300 ${n > 0 ? 'border-amber-300 bg-amber-50' : ''}`}>
            <p className="text-2xl font-bold">{n}</p><p className="text-xs text-slate-600">{label}</p>
          </Link>
        ))}
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <p className="text-sm text-slate-500">North Star — buổi học hoàn thành tuần này</p>
          <p className="text-4xl font-extrabold text-brand-800">{data.northStar.completedThisWeek}</p>
          <div className="mt-4 flex h-32 items-end gap-2">
            {data.northStar.weekly.length === 0 && <p className="text-sm text-slate-400">Chưa có dữ liệu</p>}
            {data.northStar.weekly.map((w) => (
              <div key={w.week} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-xs font-semibold">{w.count}</span>
                <div className="w-full rounded-t bg-brand-500" style={{ height: `${(w.count / max) * 100}%`, minHeight: 4 }} />
                <span className="text-[10px] text-slate-400">{formatDate(w.week).slice(0, 5)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-5">
          <p className="mb-3 text-sm text-slate-500">Phễu 30 ngày</p>
          {[
            ['Yêu cầu được đăng', f.requests, null],
            ['Có ≥1 gia sư sẵn sàng', f.gotConfirmedTutor, pct(f.gotConfirmedTutor, f.requests)],
            ['Đặt học thử', f.trialBooked, pct(f.trialBooked, f.requests)],
            ['Thành lớp chính thức', f.becameActive, pct(f.becameActive, f.trialBooked) + ' từ học thử'],
          ].map(([label, n, rate]) => (
            <div key={label as string} className="flex items-center justify-between border-b border-slate-100 py-2 last:border-0">
              <span>{label}</span><span><b>{n}</b>{rate ? <span className="ml-2 text-sm text-slate-500">{rate}</span> : null}</span>
            </div>
          ))}
        </div>
        <div className="card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 lg:col-span-2">
          <div><p className="text-xs text-slate-500">Gia sư đã duyệt</p><p className="text-xl font-bold">{data.supply.approvedTutors}</p></div>
          <div><p className="text-xs text-slate-500">Gia sư từng có lớp</p><p className="text-xl font-bold">{data.supply.tutorsEverActivated} <span className="text-sm font-normal text-slate-500">({pct(data.supply.tutorsEverActivated, data.supply.approvedTutors)})</span></p></div>
          <div><p className="text-xs text-slate-500">Lớp đang hoạt động</p><p className="text-xl font-bold">{data.activeEngagements}</p></div>
          <div><p className="text-xs text-slate-500">Doanh thu 30 ngày</p><p className="text-xl font-bold">{formatVnd(data.revenue30d)}</p></div>
          <div><p className="text-xs text-slate-500">Thời gian duyệt TB</p><p className="text-xl font-bold">{data.supply.avgReviewHours !== null ? `${data.supply.avgReviewHours.toFixed(1)} giờ` : '—'}</p></div>
          <div><p className="text-xs text-slate-500">Gia sư mới (30 ngày)</p><p className="text-xl font-bold">{data.supply.newTutors30}</p></div>
        </div>
      </div>
    </>
  );
}

export default function Page() { return <AdminShell><OverviewPage /></AdminShell>; }
