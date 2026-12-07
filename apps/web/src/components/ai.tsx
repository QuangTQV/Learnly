'use client';
import { Printer, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { LessonPlanOutput, ProgressReportOutput, WorksheetOutput } from '@learnly/shared';
import { useApi } from '@/lib/hooks';
import { Alert, Badge } from './ui';

export interface AiStatus { enabled: boolean; used: number; limit: number; remaining: number }

export function useAiStatus() {
  return useApi<AiStatus>('/ai/status');
}

/** Dòng nhắc nội dung do AI tạo — người dùng luôn cần kiểm tra lại. */
export function AiDisclaimer({ children = 'Nội dung do AI tạo — hãy đọc lại và chỉnh sửa trước khi sử dụng.' }: { children?: React.ReactNode }) {
  return <p className="flex items-center gap-1.5 text-xs text-violet-700"><Sparkles className="h-3.5 w-3.5" /> {children}</p>;
}

/** Hiện trạng thái AI: chưa bật / hết lượt / số lượt còn lại. Trả null nếu đang tải. */
export function AiQuota({ status }: { status: AiStatus | null }) {
  if (!status) return null;
  if (!status.enabled) return <Alert kind="info">Tính năng AI chưa được bật trên hệ thống. Vui lòng liên hệ quản trị viên.</Alert>;
  if (status.remaining === 0) return <Alert kind="warning">Bạn đã dùng hết {status.limit} lượt AI hôm nay. Hạn mức được làm mới lúc 0 giờ.</Alert>;
  return <p className="text-xs text-slate-500">Còn {status.remaining}/{status.limit} lượt AI hôm nay</p>;
}

export function AiThinking({ label = 'AI đang soạn…', hint }: { label?: string; hint?: string }) {
  return (
    <div className="card flex items-center gap-3 border-violet-200 bg-violet-50 p-4 text-violet-900">
      <Sparkles className="h-5 w-5 animate-pulse" />
      <div><p className="font-medium">{label}</p>{hint && <p className="text-sm text-violet-700">{hint}</p>}</div>
    </div>
  );
}

function List({ items }: { items: string[] }) {
  if (!items.length) return null;
  return <ul className="list-disc space-y-1 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="break-inside-avoid"><h3 className="mb-1.5 font-semibold text-slate-900">{title}</h3><div className="text-[15px] leading-relaxed text-slate-700">{children}</div></section>;
}

export function LessonPlanView({ plan, meta }: { plan: LessonPlanOutput; meta?: string }) {
  const total = plan.activities.reduce((n, a) => n + a.minutes, 0);
  return (
    <div className="space-y-5">
      <div><h2 className="text-xl font-bold">{plan.title}</h2>{meta && <p className="text-sm text-slate-500">{meta} · {total} phút</p>}</div>
      <Section title="Mục tiêu"><List items={plan.objectives} /></Section>
      {plan.materials.length > 0 && <Section title="Chuẩn bị"><List items={plan.materials} /></Section>}
      <Section title="Tiến trình buổi học">
        <ol className="space-y-3">
          {plan.activities.map((a, i) => (
            <li key={i} className="break-inside-avoid rounded-xl border border-slate-200 p-3">
              <p className="font-medium text-slate-900"><Badge color="brand">{a.minutes} phút</Badge> <span className="ml-1">{i + 1}. {a.name}</span></p>
              <p className="mt-1.5 whitespace-pre-line">{a.description}</p>
            </li>
          ))}
        </ol>
      </Section>
      {plan.homework && <Section title="Bài tập về nhà"><p className="whitespace-pre-line">{plan.homework}</p></Section>}
      {plan.differentiation && <Section title="Điều chỉnh theo trình độ"><p className="whitespace-pre-line">{plan.differentiation}</p></Section>}
      {plan.assessment && <Section title="Đánh giá cuối buổi"><p className="whitespace-pre-line">{plan.assessment}</p></Section>}
      {plan.tutorNotes && <Section title="Lưu ý cho gia sư"><p className="whitespace-pre-line">{plan.tutorNotes}</p></Section>}
    </div>
  );
}

const DIFF = { EASY: ['Cơ bản', 'green'], MEDIUM: ['Trung bình', 'amber'], HARD: ['Nâng cao', 'red'] } as const;

/** Phiếu bài tập: chế độ đề cho học sinh / có đáp án; in được (ẩn phần giao diện khi in). */
export function WorksheetView({ sheet, meta, canShowAnswers }: { sheet: WorksheetOutput; meta?: string; canShowAnswers: boolean }) {
  const [answers, setAnswers] = useState(false);
  const show = canShowAnswers && answers;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        {canShowAnswers && (
          <div className="flex rounded-xl bg-slate-100 p-1 text-sm">
            {([[false, 'Đề cho học sinh'], [true, 'Kèm đáp án & lời giải']] as const).map(([v, l]) => (
              <button key={l} type="button" aria-pressed={answers === v} onClick={() => setAnswers(v)} className={`rounded-lg px-3 py-1.5 font-medium ${answers === v ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50"><Printer className="h-4 w-4" /> In / Lưu PDF</button>
      </div>
      <div className="space-y-4">
        <div><h2 className="text-xl font-bold">{sheet.title}</h2>{meta && <p className="text-sm text-slate-500">{meta}</p>}</div>
        <p className="italic text-slate-600">{sheet.instructions}</p>
        <p className="hidden print:block">Họ tên: ………………………………………… Ngày: ……………</p>
        <ol className="space-y-4">
          {sheet.questions.map((q) => (
            <li key={q.number} className="break-inside-avoid">
              <p className="whitespace-pre-line text-[15px]"><b>Câu {q.number}.</b> <span className="print:hidden"><Badge color={DIFF[q.difficulty][1]}>{DIFF[q.difficulty][0]}</Badge> </span>{q.content}</p>
              {q.choices.length > 0 && (
                <div className="mt-1.5 grid gap-1 pl-5 sm:grid-cols-2">
                  {q.choices.map((c, i) => <p key={i}>{'ABCD'[i]}. {c}</p>)}
                </div>
              )}
              {show && (
                <div className="mt-2 rounded-lg bg-emerald-50 p-3 text-sm">
                  <p><b>Đáp án:</b> {q.answer}</p>
                  {q.solution && <p className="mt-1 whitespace-pre-line"><b>Lời giải:</b> {q.solution}</p>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function ProgressReportView({ report }: { report: ProgressReportOutput }) {
  return (
    <div className="space-y-4">
      <p className="text-[15px] leading-relaxed">{report.overview}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Section title="Điểm mạnh"><List items={report.strengths} /></Section>
        <Section title="Cần cải thiện"><List items={report.improvements} /></Section>
      </div>
      {report.topicsCovered.length > 0 && <Section title="Nội dung đã học"><div className="flex flex-wrap gap-1.5">{report.topicsCovered.map((t) => <Badge key={t}>{t}</Badge>)}</div></Section>}
      <Section title="Chuyên cần"><p>{report.attendance}</p></Section>
      <Section title="Phụ huynh có thể hỗ trợ ở nhà"><List items={report.homeAdvice} /></Section>
      <Section title="Trọng tâm giai đoạn tới"><List items={report.nextSteps} /></Section>
    </div>
  );
}
