'use client';
import { Bookmark, BookmarkCheck, ExternalLink, Send, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  AI_DIFFICULTY_LABELS, AI_FEATURE_LABELS, AI_FORMAT_LABELS, LessonPlanOutput, WORKSHEET_DIFFICULTIES, WORKSHEET_FORMATS, WorksheetOutput,
} from '@learnly/shared';
import { AiDisclaimer, AiQuota, AiThinking, LessonPlanView, WorksheetView, useAiStatus } from '@/components/ai';
import { TutorNav } from '@/components/pages/tutor-nav';
import { useCatalog } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, Container, Empty, Field, Modal, PageHeader, Spinner, Tabs } from '@/components/ui';
import { del, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime } from '@/lib/format';

interface Klass { id: string; status: string; role: 'tutor' | 'parent'; subjectName: string; gradeName: string; studentName: string }
interface Generated<T> { id: string; output: T }
interface LibItem { id: string; feature: 'LESSON_PLAN' | 'WORKSHEET'; title: string; createdAt: string; savedAt: string | null; sharedAt: string | null; engagementId: string | null }
type Tab = 'LESSON_PLAN' | 'WORKSHEET' | 'LIBRARY';

const ACTIVE = ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'];

function Assistant() {
  const [tab, setTab] = useState<Tab>('LESSON_PLAN');
  const status = useAiStatus();
  const klasses = useApi<Klass[]>('/engagements');
  const mine = (klasses.data ?? []).filter((k) => k.role === 'tutor' && ACTIVE.includes(k.status));
  return (
    <Container className="max-w-4xl py-8">
      <div className="print:hidden">
        <PageHeader title="Trợ lý AI" subtitle="Soạn giáo án và phiếu bài tập bám sát chương trình GDPT 2018, cá nhân hóa theo học sinh của bạn." />
        <TutorNav />
        <div className="mb-4"><AiQuota status={status.data} /></div>
        <Tabs value={tab} onChange={setTab} tabs={[
          { value: 'LESSON_PLAN', label: 'Giáo án' }, { value: 'WORKSHEET', label: 'Phiếu bài tập' }, { value: 'LIBRARY', label: 'Thư viện của tôi' },
        ]} />
      </div>
      {!klasses.data && !klasses.error ? <Spinner /> : tab === 'LIBRARY'
        ? <Library classes={mine} />
        : <Generator key={tab} kind={tab} classes={mine} disabled={!status.data?.enabled || status.data.remaining === 0} onUsed={status.reload} />}
    </Container>
  );
}

function Generator({ kind, classes, disabled, onUsed }: { kind: 'LESSON_PLAN' | 'WORKSHEET'; classes: Klass[]; disabled: boolean; onUsed: () => void }) {
  const catalog = useCatalog();
  const [f, setF] = useState({
    engagementId: classes[0]?.id ?? '', subjectId: '', gradeLevelId: '', topic: '', notes: '',
    durationMinutes: 90, difficulty: 'MIXED' as (typeof WORKSHEET_DIFFICULTIES)[number], format: 'MIXED' as (typeof WORKSHEET_FORMATS)[number], questionCount: 8,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Generated<LessonPlanOutput | WorksheetOutput> | null>(null);
  const [saved, setSaved] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const klass = classes.find((k) => k.id === f.engagementId);
  const meta = klass ? `${klass.subjectName} · ${klass.gradeName} · ${klass.studentName}` : [catalog?.subjects.find((s) => s.id === f.subjectId)?.name, catalog?.grades.find((g) => g.id === f.gradeLevelId)?.name].filter(Boolean).join(' · ');

  const submit = async () => {
    setPending(true); setError(null); setResult(null); setSaved(false); setNotice(null);
    const target = f.engagementId ? { engagementId: f.engagementId } : { subjectId: f.subjectId, gradeLevelId: f.gradeLevelId };
    const body = kind === 'LESSON_PLAN'
      ? { ...target, topic: f.topic, durationMinutes: f.durationMinutes, notes: f.notes || undefined }
      : { ...target, topic: f.topic, difficulty: f.difficulty, format: f.format, questionCount: f.questionCount, notes: f.notes || undefined };
    try {
      setResult(await post(kind === 'LESSON_PLAN' ? '/ai/lesson-plan' : '/ai/worksheet', body));
    } catch (e) { setError((e as Error).message); } finally { setPending(false); onUsed(); }
  };

  const toggleSave = async () => {
    if (!result) return;
    try { if (saved) await del(`/ai/generations/${result.id}/save`); else await post(`/ai/generations/${result.id}/save`); setSaved(!saved); } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="space-y-5">
      <div className="card space-y-4 p-5 print:hidden">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Dạy cho lớp" hint={f.engagementId ? 'AI dùng tình hình học tập và các buổi gần đây của học sinh để cá nhân hóa.' : undefined}>
            <select className="input" value={f.engagementId} onChange={(e) => setF({ ...f, engagementId: e.target.value })}>
              {classes.map((k) => <option key={k.id} value={k.id}>{k.studentName} — {k.subjectName} {k.gradeName}</option>)}
              <option value="">Không gắn với lớp nào (chọn môn, lớp)</option>
            </select>
          </Field>
          {!f.engagementId && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Môn">
                <select className="input" value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>
                  <option value="">Chọn</option>{catalog?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Lớp">
                <select className="input" value={f.gradeLevelId} onChange={(e) => setF({ ...f, gradeLevelId: e.target.value })}>
                  <option value="">Chọn</option>{catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </Field>
            </div>
          )}
        </div>
        <Field label="Chủ đề / bài học" hint="Càng cụ thể càng tốt, VD: “Hệ thức Vi-ét và ứng dụng” hoặc “Thì hiện tại hoàn thành – phân biệt với quá khứ đơn”">
          <input className="input" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} maxLength={200} />
        </Field>
        {kind === 'LESSON_PLAN' ? (
          <Field label="Thời lượng buổi học">
            <select className="input" value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: Number(e.target.value) })}>
              {[45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}
            </select>
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Mức độ">
              <select className="input" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value as typeof f.difficulty })}>
                {WORKSHEET_DIFFICULTIES.map((d) => <option key={d} value={d}>{AI_DIFFICULTY_LABELS[d]}</option>)}
              </select>
            </Field>
            <Field label="Dạng câu hỏi">
              <select className="input" value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as typeof f.format })}>
                {WORKSHEET_FORMATS.map((d) => <option key={d} value={d}>{AI_FORMAT_LABELS[d]}</option>)}
              </select>
            </Field>
            <Field label="Số câu">
              <select className="input" value={f.questionCount} onChange={(e) => setF({ ...f, questionCount: Number(e.target.value) })}>
                {[5, 8, 10, 15, 20].map((n) => <option key={n} value={n}>{n} câu</option>)}
              </select>
            </Field>
          </div>
        )}
        <Field label="Yêu cầu thêm (không bắt buộc)">
          <textarea className="input min-h-20" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={1500}
            placeholder={kind === 'LESSON_PLAN' ? 'VD: Học sinh hay nhầm dấu khi chuyển vế, cần nhiều ví dụ trực quan' : 'VD: Bám sát dạng đề thi vào 10 Hà Nội, có 2 câu thực tế'} />
        </Field>
        <Alert>{error}</Alert>
        <Button className="w-full sm:w-auto" size="lg" loading={pending} disabled={disabled || f.topic.trim().length < 3 || (!f.engagementId && (!f.subjectId || !f.gradeLevelId))} onClick={submit}>
          <Sparkles className="h-4 w-4" /> {kind === 'LESSON_PLAN' ? 'Soạn giáo án' : 'Tạo phiếu bài tập'}
        </Button>
      </div>

      {pending && <AiThinking label={kind === 'LESSON_PLAN' ? 'AI đang soạn giáo án…' : 'AI đang ra đề và tự kiểm tra đáp án…'} hint="Thường mất 20–60 giây." />}

      {result && (
        <div className="card p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <AiDisclaimer />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={toggleSave}>{saved ? <><BookmarkCheck className="h-4 w-4" /> Đã lưu</> : <><Bookmark className="h-4 w-4" /> Lưu vào thư viện</>}</Button>
              {kind === 'WORKSHEET' && classes.length > 0 && <Button size="sm" onClick={() => setSharing(true)}><Send className="h-4 w-4" /> Gửi cho học sinh</Button>}
            </div>
          </div>
          {notice && <div className="mb-4 print:hidden"><Alert kind="success">{notice}</Alert></div>}
          {kind === 'LESSON_PLAN'
            ? <LessonPlanView plan={result.output as LessonPlanOutput} meta={meta} />
            : <WorksheetView sheet={result.output as WorksheetOutput} meta={meta} canShowAnswers />}
        </div>
      )}
      {sharing && result && (
        <ShareModal id={result.id} classes={classes} defaultId={f.engagementId} onClose={() => setSharing(false)}
          onDone={(k) => { setSharing(false); setSaved(true); setNotice(`Đã gửi phiếu bài tập (không kèm đáp án) cho lớp của ${k.studentName}. Phụ huynh nhận được thông báo.`); }} />
      )}
    </div>
  );
}

function ShareModal({ id, classes, defaultId, onClose, onDone }: { id: string; classes: Klass[]; defaultId: string; onClose: () => void; onDone: (k: Klass) => void }) {
  const [engagementId, setEngagementId] = useState(defaultId || classes[0]?.id || '');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title="Gửi phiếu bài tập cho học sinh">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Phụ huynh và học sinh xem được đề bài trong trang lớp học. Đáp án và lời giải chỉ bạn xem được.</p>
        <Field label="Lớp">
          <select className="input" value={engagementId} onChange={(e) => setEngagementId(e.target.value)}>
            {classes.map((k) => <option key={k.id} value={k.id}>{k.studentName} — {k.subjectName} {k.gradeName}</option>)}
          </select>
        </Field>
        <Alert>{error}</Alert>
        <Button className="w-full" loading={pending} onClick={async () => {
          setPending(true); setError(null);
          try { await post(`/ai/generations/${id}/share`, { engagementId }); onDone(classes.find((k) => k.id === engagementId)!); } catch (e) { setError((e as Error).message); setPending(false); }
        }}>Gửi</Button>
      </div>
    </Modal>
  );
}

function Library({ classes }: { classes: Klass[] }) {
  const [filter, setFilter] = useState<'' | 'LESSON_PLAN' | 'WORKSHEET'>('');
  const { data, loading } = useApi<LibItem[]>(`/ai/library${filter ? `?feature=${filter}` : ''}`);
  const className = (id: string | null) => classes.find((k) => k.id === id)?.studentName;
  return (
    <div>
      <div className="mb-3 flex gap-2">
        {([['', 'Tất cả'], ['LESSON_PLAN', 'Giáo án'], ['WORKSHEET', 'Phiếu bài tập']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)} className={`chip ${filter === v ? 'border-brand-600 bg-brand-50 text-brand-800' : ''}`}>{l}</button>
        ))}
      </div>
      {loading && !data ? <Spinner /> : !data?.length ? <Empty title="Chưa có tài liệu">Tài liệu bạn tạo bằng AI sẽ xuất hiện ở đây.</Empty> : (
        <div className="card divide-y divide-slate-100">
          {data.map((g) => (
            <Link key={g.id} href={`/tai-lieu/${g.id}`} className="flex items-center justify-between gap-3 p-4 hover:bg-slate-50">
              <div className="min-w-0">
                <p className="truncate font-medium">{g.title}</p>
                <p className="text-sm text-slate-500">{AI_FEATURE_LABELS[g.feature]} · {formatDateTime(g.createdAt)}{g.sharedAt && className(g.engagementId) ? ` · đã gửi lớp ${className(g.engagementId)}` : ''}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {g.savedAt && <Badge color="brand">Đã lưu</Badge>}
                {g.sharedAt && <Badge color="green">Đã gửi</Badge>}
                <ExternalLink className="h-4 w-4 text-slate-400" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Assistant /></RequireAuth>; }
