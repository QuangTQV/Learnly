'use client';
import { ArrowLeft } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import type { LessonPlanOutput, WorksheetOutput } from '@learnly/shared';
import { AiDisclaimer, LessonPlanView, WorksheetView } from '@/components/ai';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Container, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatDateTime } from '@/lib/format';

interface Doc {
  id: string; feature: 'LESSON_PLAN' | 'WORKSHEET'; title: string; createdAt: string; isOwner: boolean;
  input: { subjectName?: string; gradeName?: string }; output: LessonPlanOutput | WorksheetOutput;
}

function DocPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error } = useApi<Doc>(`/ai/generations/${id}`);
  if (error) return <Container className="py-8"><Alert>{error.message}</Alert></Container>;
  if (!data) return <Spinner />;
  const meta = [data.input.subjectName, data.input.gradeName, formatDateTime(data.createdAt)].filter(Boolean).join(' · ');
  return (
    <Container className="max-w-3xl py-8">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <button type="button" onClick={() => router.back()} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Quay lại</button>
        {data.isOwner && <AiDisclaimer />}
      </div>
      <div className="card p-6">
        {data.feature === 'LESSON_PLAN'
          ? <LessonPlanView plan={data.output as LessonPlanOutput} meta={meta} />
          : <WorksheetView sheet={data.output as WorksheetOutput} meta={meta} canShowAnswers={data.isOwner} />}
      </div>
    </Container>
  );
}

export default function Page() { return <RequireAuth><DocPage /></RequireAuth>; }
