'use client';
import { FileText, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type { ProgressReportOutput } from '@learnly/shared';
import { AiDisclaimer, AiThinking, ProgressReportView } from '../ai';
import { Alert, Button } from '../ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate, formatDateTime } from '@/lib/format';

interface ReportState {
  report: { id: string; createdAt: string; output: ProgressReportOutput; sessionCount: number | null } | null;
  upToDate: boolean; canGenerate: boolean; sessionsWithNotes: number; minSessions: number; aiEnabled: boolean;
}

/** Báo cáo tiến bộ do AI tổng hợp từ nhật ký buổi học — phụ huynh và gia sư cùng xem. */
export function ProgressReportSection({ engagementId, isTutor }: { engagementId: string; isTutor: boolean }) {
  const { data, setData } = useApi<ReportState>(`/ai/engagements/${engagementId}/progress-report`);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  if (!data || (!data.aiEnabled && !data.report)) return null;
  const generate = async () => {
    setPending(true); setError(null);
    try { setData(await post<ReportState>(`/ai/engagements/${engagementId}/progress-report`)); setExpanded(true); } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };
  const missing = data.minSessions - data.sessionsWithNotes;
  return (
    <section className="card overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 font-semibold"><Sparkles className="h-4 w-4 text-violet-600" /> Báo cáo tiến bộ</h2>
      <div className="space-y-3 p-4">
        {!data.report && missing > 0 && (
          <p className="text-sm text-slate-500">
            Báo cáo được tổng hợp từ nhận xét sau mỗi buổi học. {isTutor ? 'Ghi nhận' : 'Cần'} thêm {missing} buổi học có nhận xét để tạo báo cáo đầu tiên.
          </p>
        )}
        {data.report && (
          <>
            <p className="text-sm text-slate-500">
              Tổng hợp {data.report.sessionCount ? `${data.report.sessionCount} buổi học` : 'nhật ký học tập'} · cập nhật {formatDate(data.report.createdAt)}
              {!data.upToDate && ' · đã có buổi học mới'}
            </p>
            {expanded ? <ProgressReportView report={data.report.output} /> : <p className="line-clamp-3 text-[15px]">{data.report.output.overview}</p>}
            <button type="button" className="link text-sm" onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu gọn' : 'Xem đầy đủ'}</button>
            <AiDisclaimer>Báo cáo do AI tổng hợp từ nhận xét của gia sư sau mỗi buổi học.</AiDisclaimer>
          </>
        )}
        {pending && <AiThinking label="AI đang tổng hợp báo cáo…" hint="Thường mất 15–40 giây." />}
        <Alert>{error}</Alert>
        {data.canGenerate && !pending && (
          <Button size="sm" variant={data.report ? 'outline' : 'primary'} onClick={generate}>
            <Sparkles className="h-4 w-4" /> {data.report ? 'Cập nhật báo cáo với các buổi mới' : 'Tạo báo cáo tiến bộ'}
          </Button>
        )}
      </div>
    </section>
  );
}

interface SharedDoc { id: string; feature: string; title: string; sharedAt: string }

/** Phiếu bài tập gia sư đã gửi cho lớp. */
export function SharedDocsSection({ engagementId, isTutor }: { engagementId: string; isTutor: boolean }) {
  const { data } = useApi<SharedDoc[]>(`/ai/engagements/${engagementId}/shared`);
  if (!data) return null;
  if (!data.length && !isTutor) return null;
  return (
    <section className="card overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 font-semibold"><FileText className="h-4 w-4" /> Phiếu bài tập</h2>
      {data.length ? (
        <div className="divide-y divide-slate-100">
          {data.map((d) => (
            <Link key={d.id} href={`/tai-lieu/${d.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50">
              <span className="truncate font-medium">{d.title}</span>
              <span className="shrink-0 text-sm text-slate-500">{formatDateTime(d.sharedAt)}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="p-4 text-sm text-slate-500">Tạo phiếu bài tập vừa sức học sinh trong <Link href="/gia-su-panel/tro-ly-ai" className="link">Trợ lý AI</Link> và gửi cho lớp.</p>
      )}
    </section>
  );
}
