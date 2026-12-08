'use client';
import { AlertTriangle, BookOpen, CalendarPlus, CheckCircle2, MapPin, MessageCircle, Phone, Star } from 'lucide-react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { DAY_LABELS, describeWeeklySchedule, DISPUTE_TYPES, LABELS, minuteToHHMM, vnDateIso } from '@learnly/shared';
import { FreeSlotPicker } from '@/components/domain';
import { AiSessionNote } from '@/components/pages/ai-helpers';
import { ProgressReportSection, SharedDocsSection } from '@/components/pages/class-ai';
import { HomeworkSection, TuitionSection } from '@/components/pages/classroom';
import { PushPrompt } from '@/components/push';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Avatar, Badge, Button, ButtonLink, Container, Empty, Field, Modal, PageHeader, Spinner, StarInput, Stars } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDate, formatDateTime, formatVnd } from '@/lib/format';
import type { Order, Session } from '@/lib/types';

interface Review { id: string; rating: number; comment: string; tutorReply: string | null; status: string; criteria: Record<string, number> | null }
interface Detail {
  id: string; status: string; role: 'tutor' | 'parent'; origin: 'MARKETPLACE' | 'TUTOR_OWN'; mode: string; hourlyRate: number; sessionMinutes: number;
  subjectName: string; gradeName: string; startedAt: string | null; endedAt: string | null; endReason: string | null; trialFeedback: string | null;
  conversationId: string | null;
  student: { id: string; fullName: string; learningNotes: string | null; schoolName: string | null };
  tutor: { id: string; slug: string; fullName: string; avatarUrl: string | null; phone: string | null };
  parent: { id: string; fullName: string; phone: string | null };
  location: { provinceName: string | null; wardName: string | null; addressDetail: string | null } | null;
  requestDescription: string | null;
  schedules: { dayOfWeek: number; startMinute: number; durationMinutes: number }[];
  sessions: Session[];
  orders?: Order[];
  myReview: Review | null;
  tutorReview?: Review | null;
  canReview: boolean;
  disputes: { id: string; type: string; status: string; resolution: string | null; createdAt: string }[];
}

const sessionColor: Record<string, 'blue' | 'green' | 'slate' | 'red' | 'amber'> = {
  SCHEDULED: 'blue', COMPLETED: 'green', CANCELLED: 'slate', NO_SHOW_TUTOR: 'red', NO_SHOW_STUDENT: 'red', DISPUTED: 'amber',
};
const phoneText = (p: string) => '0' + p.replace(/^\+84/, '');

function EngagementPage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const { data: e, loading, error, reload } = useApi<Detail>(`/engagements/${id}`);
  const [modal, setModal] = useState<null | { kind: 'complete' | 'cancel' | 'dispute'; session?: Session } | { kind: 'decision' | 'review' | 'end' | 'add' }>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Trang lớp dài nhanh theo thời gian: mặc định chỉ hiện vài buổi gần nhất
  const [showAll, setShowAll] = useState({ upcoming: false, history: false });

  if (loading && !e) return <Spinner />;
  if (error || !e) return <Container className="py-10"><Empty title="Không tìm thấy lớp học">{error?.message}</Empty></Container>;

  const isTutor = e.role === 'tutor';
  const now = Date.now();
  const upcoming = e.sessions.filter((s) => s.status === 'SCHEDULED' && new Date(s.endsAt).getTime() > now);
  const needsAction = e.sessions.filter((s) => s.status === 'SCHEDULED' && new Date(s.startsAt).getTime() <= now);
  const history = e.sessions.filter((s) => s.status !== 'SCHEDULED').reverse();
  const trial = e.sessions.filter((s) => s.isTrial).pop();
  const canDecide = !isTutor && (e.status === 'TRIAL_COMPLETED' || (e.status === 'TRIAL_SCHEDULED' && trial && trial.status === 'SCHEDULED' && new Date(trial.startsAt).getTime() < now));
  const needsTrialReschedule = e.status === 'TRIAL_SCHEDULED' && !e.sessions.some((s) => s.isTrial && s.status === 'SCHEDULED');
  const pendingOrder = e.orders?.find((o) => o.status === 'PENDING');
  const live = ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'].includes(e.status);
  const counterpart = isTutor ? { name: e.parent.fullName, phone: e.parent.phone, label: 'Phụ huynh' } : { name: e.tutor.fullName, phone: e.tutor.phone, label: 'Gia sư' };

  const contactCard = (
<div className="card p-5">
            <div className="flex items-center gap-3">
              <Avatar url={isTutor ? null : e.tutor.avatarUrl} name={counterpart.name} size={48} />
              <div><p className="text-xs text-slate-500">{counterpart.label}</p><p className="font-semibold">{counterpart.name}</p></div>
            </div>
            {counterpart.phone ? (
              <a href={`tel:${counterpart.phone}`} className="mt-3 flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 font-semibold text-brand-800"><Phone className="h-4 w-4" /> {phoneText(counterpart.phone)}</a>
            ) : <p className="mt-3 text-sm text-slate-500">Thông tin liên hệ được ẩn khi lớp không còn hoạt động.</p>}
            {e.location && (
              <p className="mt-3 flex items-start gap-2 text-sm text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {[e.location.addressDetail, e.location.wardName, e.location.provinceName].filter(Boolean).join(', ')}</p>
            )}
            {e.mode === 'ONLINE' && <p className="mt-3 text-sm text-slate-600">Học online — hai bên thống nhất công cụ (Google Meet, Zoom…) qua tin nhắn.</p>}
          </div>
  );
  const inTrial = e.status === 'TRIAL_SCHEDULED';

  const quick = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setMsg(null);
    try { await fn(); await reload(); } catch (err) { setMsg((err as Error).message); } finally { setBusy(null); }
  };

  const sessionRow = (s: Session) => {
    const started = new Date(s.startsAt).getTime() <= now;
    return (
      <div key={s.id} className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-medium">{formatDateTime(s.startsAt)}</span>
            {s.isTrial && <Badge color="violet">Học thử</Badge>}
            <Badge color={sessionColor[s.status]}>{LABELS.sessionStatus[s.status as keyof typeof LABELS.sessionStatus]}</Badge>
            {s.isLateCancel && <Badge color="red">Hủy muộn</Badge>}
          </div>
          <div className="flex flex-wrap gap-2">
            {s.status === 'SCHEDULED' && isTutor && started && <Button size="sm" onClick={() => setModal({ kind: 'complete', session: s })}>Ghi nhận buổi học</Button>}
            {s.status === 'SCHEDULED' && !started && live && <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'cancel', session: s })}>Hủy buổi</Button>}
            {s.status === 'COMPLETED' && !isTutor && !s.parentConfirmedAt && !s.autoConfirmedAt && (
              <Button size="sm" variant="secondary" loading={busy === s.id} onClick={() => quick(s.id, () => post(`/sessions/${s.id}/confirm`))}>Xác nhận đã học</Button>
            )}
            {started && ['SCHEDULED', 'COMPLETED'].includes(s.status) && <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'dispute', session: s })}>Báo sự cố</Button>}
          </div>
        </div>
        {s.status === 'COMPLETED' && s.tutorSummary && (
          <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            {s.topicsCovered.length > 0 && <p className="mb-1 font-medium text-slate-800">📘 {s.topicsCovered.join(' · ')}</p>}
            <p className="whitespace-pre-line">{s.tutorSummary}</p>
            {s.homework && <p className="mt-1.5"><b>Bài tập về nhà:</b> {s.homework}</p>}
            {(s.parentConfirmedAt || s.autoConfirmedAt) && <p className="mt-1.5 text-xs text-emerald-700">✓ Phụ huynh đã xác nhận</p>}
          </div>
        )}
        {s.status === 'CANCELLED' && s.cancelReason && <p className="mt-1 text-sm text-slate-500">Lý do: {s.cancelReason}</p>}
      </div>
    );
  };

  const moreButton = (key: 'upcoming' | 'history', total: number) => total > 3 && (
    <button type="button" className="w-full px-4 py-3 text-sm font-medium text-brand-700 hover:bg-slate-50" onClick={() => setShowAll((x) => ({ ...x, [key]: !x[key] }))}>
      {showAll[key] ? 'Thu gọn' : `Xem thêm ${total - 3} buổi`}
    </button>
  );
  return (
    <Container className="py-8">
      <PageHeader
        title={`${e.subjectName} · ${e.gradeName}`}
        subtitle={<><span className="mr-2">{e.student.fullName} học với <Link href={`/gia-su/${e.tutor.slug}`} className="link">{e.tutor.fullName}</Link></span><Badge color={e.status === 'ACTIVE' ? 'green' : e.status.startsWith('TRIAL') ? 'amber' : 'slate'}>{LABELS.engagementStatus[e.status as keyof typeof LABELS.engagementStatus]}</Badge></>}
        actions={<>
          {e.conversationId && <ButtonLink href={`/tin-nhan?c=${e.conversationId}`} variant="outline"><MessageCircle className="h-4 w-4" /> Nhắn tin</ButtonLink>}
          {live && e.status !== 'TRIAL_COMPLETED' && <Button variant="secondary" onClick={() => setModal({ kind: 'add' })}><CalendarPlus className="h-4 w-4" /> {needsTrialReschedule ? 'Đặt lại giờ học thử' : 'Thêm buổi'}</Button>}
        </>}
      />
      {params.get('booked') && <div className="mb-5"><Alert kind="success">Đã đặt lịch học thử! Gia sư đã nhận được thông báo. Bạn có thể liên hệ trực tiếp qua số điện thoại bên dưới hoặc nhắn tin trên Learnly.</Alert></div>}
      <div className="mb-5"><Alert>{msg}</Alert></div>
      <PushPrompt />

      {canDecide && (
        <div className="card mb-6 border-amber-200 bg-amber-50 p-5">
          <p className="text-lg font-semibold text-amber-900">Buổi học thử đã diễn ra — bạn có muốn tiếp tục với gia sư {e.tutor.fullName}?</p>
          {trial?.tutorSummary && <p className="mt-2 text-sm text-amber-900"><b>Nhận xét của gia sư:</b> {trial.tutorSummary}</p>}
          <div className="mt-4"><Button onClick={() => setModal({ kind: 'decision' })}>Quyết định</Button></div>
        </div>
      )}
      {isTutor && pendingOrder && (
        <div className="card mb-6 flex flex-col gap-3 border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-amber-900">Phí kết nối <b>{formatVnd(pendingOrder.amount)}</b> — hạn thanh toán {formatDateTime(pendingOrder.dueAt)}.</p>
          <ButtonLink href="/gia-su-panel/thanh-toan">Thanh toán</ButtonLink>
        </div>
      )}
      {isTutor && e.status === 'TRIAL_COMPLETED' && (
        <div className="mb-6"><Alert kind="info">Đang chờ phụ huynh quyết định sau buổi học thử. Bạn không mất phí nếu phụ huynh không tiếp tục.</Alert></div>
      )}

      {inTrial && !canDecide && <TrialSteps isTutor={isTutor} trialAt={trial?.status === 'SCHEDULED' ? trial.startsAt : null} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {needsAction.length > 0 && (
            <section className="card overflow-hidden border-amber-200">
              <h2 className="border-b border-amber-100 bg-amber-50 px-4 py-3 font-semibold text-amber-900">{isTutor ? 'Cần ghi nhận' : 'Đã qua giờ học, chờ gia sư ghi nhận'}</h2>
              <div className="divide-y divide-slate-100">{needsAction.map(sessionRow)}</div>
            </section>
          )}
          <section className="card overflow-hidden">
            <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Buổi học sắp tới</h2>
            {upcoming.length ? <div className="divide-y divide-slate-100">{(showAll.upcoming ? upcoming : upcoming.slice(0, 3)).map(sessionRow)}{moreButton('upcoming', upcoming.length)}</div> : <p className="p-4 text-sm text-slate-500">{needsTrialReschedule ? 'Buổi học thử đã bị hủy — hãy đặt lại giờ học thử.' : 'Không có buổi học sắp tới.'}</p>}
          </section>
          {!(inTrial && !history.length) && <section className="card overflow-hidden">
            <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 font-semibold"><BookOpen className="h-4 w-4" /> Nhật ký học tập</h2>
            {history.length ? <div className="divide-y divide-slate-100">{(showAll.history ? history : history.slice(0, 3)).map(sessionRow)}{moreButton('history', history.length)}</div> : <p className="p-4 text-sm text-slate-500">Sau mỗi buổi, gia sư sẽ ghi lại nội dung đã dạy và bài tập về nhà tại đây.</p>}
          </section>}
          {!inTrial && <HomeworkSection engagementId={e.id} isTutor={isTutor} live={live} />}
          <TuitionSection engagementId={e.id} isTutor={isTutor} canBill={['ACTIVE', 'PAUSED', 'ENDED'].includes(e.status)} />
          {!inTrial && <ProgressReportSection engagementId={e.id} isTutor={isTutor} />}
          <SharedDocsSection engagementId={e.id} isTutor={isTutor} />
        </div>

        <aside className="contents lg:block lg:space-y-4">
          {/* Điện thoại: aside "tan" vào lưới để thẻ liên hệ lên đầu trang, các thẻ còn lại xuống cuối. */}
          <div className="order-first lg:order-none">{contactCard}</div>

          <div className="card space-y-2 p-5 text-sm">
            <h3 className="font-semibold">Thông tin lớp</h3>
            <p>Học phí: <b>{formatVnd(e.hourlyRate)}/giờ</b> · {e.sessionMinutes} phút/buổi</p>
            {e.schedules.length > 0 && <p>Lịch cố định: <b>{describeWeeklySchedule(e.schedules)}</b></p>}
            {e.startedAt && <p>Bắt đầu: {formatDate(e.startedAt)}</p>}
            {e.endedAt && <p>Kết thúc: {formatDate(e.endedAt)}{e.endReason ? ` — ${e.endReason}` : ''}</p>}
            {isTutor && e.student.learningNotes && <p className="rounded-lg bg-slate-50 p-2.5"><b>Ghi chú của phụ huynh:</b> {e.student.learningNotes}</p>}
            {isTutor && e.requestDescription && <p className="rounded-lg bg-slate-50 p-2.5"><b>Yêu cầu ban đầu:</b> {e.requestDescription}</p>}
            {e.origin === 'TUTOR_OWN' && <p className="text-xs text-slate-500">Lớp do gia sư mời tham gia Learnly.</p>}
          </div>

          {e.canReview && (
            <div className="card p-5">
              <h3 className="font-semibold">Đánh giá gia sư</h3>
              {e.myReview ? (
                <div className="mt-2 text-sm">
                  <Stars value={e.myReview.rating} />
                  <p className="mt-1 text-slate-700">{e.myReview.comment}</p>
                  {e.myReview.status === 'PENDING_MODERATION' && <p className="mt-1 text-xs text-amber-700">Đang được Learnly xem xét trước khi hiển thị.</p>}
                  <button className="link mt-2 text-sm" onClick={() => setModal({ kind: 'review' })}>Sửa đánh giá</button>
                </div>
              ) : (
                <>
                  <p className="mt-1 text-sm text-slate-600">Đánh giá của bạn giúp phụ huynh khác chọn đúng gia sư.</p>
                  <Button className="mt-3 w-full" variant="secondary" onClick={() => setModal({ kind: 'review' })}><Star className="h-4 w-4" /> Viết đánh giá</Button>
                </>
              )}
            </div>
          )}
          {isTutor && e.tutorReview && <TutorReviewReply review={e.tutorReview} onDone={reload} />}

          {e.disputes.length > 0 && (
            <div className="card p-5 text-sm">
              <h3 className="font-semibold">Khiếu nại của bạn</h3>
              {e.disputes.map((d) => (
                <div key={d.id} className="mt-2 rounded-lg bg-slate-50 p-2.5">
                  <p>{LABELS.disputeType[d.type as keyof typeof LABELS.disputeType]} · <Badge color={d.status === 'OPEN' ? 'amber' : 'slate'}>{LABELS.caseStatus[d.status as keyof typeof LABELS.caseStatus]}</Badge></p>
                  {d.resolution && <p className="mt-1 text-slate-600">{d.resolution}</p>}
                </div>
              ))}
            </div>
          )}

          {live && (
            <div className="flex flex-col gap-2">
              <Button variant="ghost" onClick={() => setModal({ kind: 'dispute' })}><AlertTriangle className="h-4 w-4" /> Gửi khiếu nại tới Learnly</Button>
              {e.status !== 'TRIAL_COMPLETED' && <Button variant="ghost" className="text-rose-600" onClick={() => setModal({ kind: 'end' })}>Kết thúc lớp học</Button>}
            </div>
          )}
        </aside>
      </div>

      {modal?.kind === 'complete' && 'session' in modal && modal.session && <CompleteModal session={modal.session} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'cancel' && 'session' in modal && modal.session && <ReasonModal title="Hủy buổi học" hint={new Date(modal.session.startsAt).getTime() - now < 12 * 3600_000 ? 'Hủy trong vòng 12 giờ trước giờ học sẽ được ghi nhận là hủy muộn.' : undefined} cta="Hủy buổi học" path={`/sessions/${modal.session.id}/cancel`} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'dispute' && <DisputeModal engagementId={e.id} session={'session' in modal ? modal.session : undefined} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'decision' && <DecisionModal e={e} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'review' && <ReviewModal engagementId={e.id} existing={e.myReview} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'end' && <ReasonModal title="Kết thúc lớp học" hint="Các buổi học sắp tới sẽ bị hủy. Hai bên vẫn xem được nhật ký học tập." cta="Kết thúc lớp" path={`/engagements/${e.id}/end`} onClose={() => setModal(null)} onDone={reload} />}
      {modal?.kind === 'add' && <AddSessionModal e={e} trial={needsTrialReschedule} onClose={() => setModal(null)} onDone={reload} />}
    </Container>
  );
}

function useSubmit(onDone: () => void, onClose: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async (fn: () => Promise<unknown>) => {
    setPending(true);
    setError(null);
    try { await fn(); onClose(); onDone(); } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };
  return { error, pending, submit };
}

function CompleteModal({ session, onClose, onDone }: { session: Session; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ tutorSummary: '', topics: '', homework: '', studentEngagement: 0 });
  const { error, pending, submit } = useSubmit(onDone, onClose);
  return (
    <Modal open onClose={onClose} title={`Ghi nhận buổi ${formatDateTime(session.startsAt)}`}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Phụ huynh sẽ nhận được tóm tắt này. Ghi chú rõ ràng giúp phụ huynh tin tưởng và gắn bó lâu dài.</p>
        <AiSessionNote sessionId={session.id} onApply={(o) => setF((x) => ({ ...x, tutorSummary: o.summary, topics: o.topicsCovered.join(', '), homework: o.homework || x.homework }))} />
        <Alert>{error}</Alert>
        <Field label="Nội dung đã dạy (cách nhau bởi dấu phẩy)"><input className="input" value={f.topics} onChange={(e) => setF({ ...f, topics: e.target.value })} placeholder={session.isTrial ? 'Kiểm tra đầu vào, Phương trình bậc hai' : 'Hệ thức Vi-ét, Bài tập ứng dụng'} /></Field>
        <Field label={session.isTrial ? 'Nhận xét đầu vào & đề xuất lộ trình' : 'Nhận xét buổi học'}><textarea className="input min-h-28" value={f.tutorSummary} onChange={(e) => setF({ ...f, tutorSummary: e.target.value })} placeholder="Học sinh nắm được…, còn yếu…, buổi sau sẽ…" /></Field>
        <Field label="Bài tập về nhà (không bắt buộc)"><textarea className="input min-h-16" value={f.homework} onChange={(e) => setF({ ...f, homework: e.target.value })} /></Field>
        <Field label="Mức độ tập trung của học sinh (không bắt buộc)"><StarInput value={f.studentEngagement} onChange={(v) => setF({ ...f, studentEngagement: v })} /></Field>
        <Button className="w-full" loading={pending} onClick={() => submit(() => post(`/sessions/${session.id}/complete`, {
          tutorSummary: f.tutorSummary, topicsCovered: f.topics.split(',').map((t) => t.trim()).filter(Boolean),
          homework: f.homework || null, studentEngagement: f.studentEngagement || null,
        }))}>Lưu & gửi cho phụ huynh</Button>
      </div>
    </Modal>
  );
}

function ReasonModal({ title, hint, cta, path, onClose, onDone }: { title: string; hint?: string; cta: string; path: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const { error, pending, submit } = useSubmit(onDone, onClose);
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="space-y-4">
        {hint && <Alert kind="warning">{hint}</Alert>}
        <Alert>{error}</Alert>
        <Field label="Lý do"><textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Button variant="danger" className="w-full" loading={pending} onClick={() => submit(() => post(path, { reason }))}>{cta}</Button>
      </div>
    </Modal>
  );
}

function DisputeModal({ engagementId, session, onClose, onDone }: { engagementId: string; session?: Session; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<string>(session ? 'NO_SHOW' : 'QUALITY');
  const [description, setDescription] = useState('');
  const { error, pending, submit } = useSubmit(onDone, onClose);
  return (
    <Modal open onClose={onClose} title={session ? `Báo sự cố buổi ${formatDateTime(session.startsAt)}` : 'Gửi khiếu nại'}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Đội ngũ Learnly sẽ xem xét nhật ký buổi học, tin nhắn liên quan và phản hồi trong vòng 48 giờ.</p>
        <Alert>{error}</Alert>
        <Field label="Loại vấn đề">
          <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
            {DISPUTE_TYPES.map((t) => <option key={t} value={t}>{LABELS.disputeType[t]}</option>)}
          </select>
        </Field>
        <Field label="Mô tả chi tiết"><textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Button className="w-full" loading={pending} onClick={() => submit(() => post('/disputes', { engagementId, sessionId: session?.id ?? null, type, description }))}>Gửi khiếu nại</Button>
      </div>
    </Modal>
  );
}

function DecisionModal({ e, onClose, onDone }: { e: Detail; onClose: () => void; onDone: () => void }) {
  const [choice, setChoice] = useState<'yes' | 'no'>('yes');
  const [days, setDays] = useState<Record<number, number>>({});
  const [startDate, setStartDate] = useState(vnDateIso(new Date()));
  const [feedback, setFeedback] = useState('');
  const { error, pending, submit } = useSubmit(onDone, onClose);
  const times = Array.from({ length: 31 }, (_, i) => 7 * 60 + i * 30);
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Modal open onClose={onClose} title="Quyết định sau buổi học thử" wide>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setChoice('yes')} className={`rounded-xl border p-3 text-left ${choice === 'yes' ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
            <CheckCircle2 className="h-5 w-5 text-brand-700" /><p className="mt-1 font-semibold">Học tiếp</p><p className="text-xs text-slate-500">Chốt lịch học cố định hằng tuần</p>
          </button>
          <button onClick={() => setChoice('no')} className={`rounded-xl border p-3 text-left ${choice === 'no' ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
            <AlertTriangle className="h-5 w-5 text-slate-500" /><p className="mt-1 font-semibold">Chưa phù hợp</p><p className="text-xs text-slate-500">Learnly gợi ý gia sư khác</p>
          </button>
        </div>
        <Alert>{error}</Alert>
        {choice === 'yes' ? (
          <>
            <Field label="Lịch học cố định" hint="Chọn các ngày và giờ bắt đầu đã thống nhất với gia sư.">
              <div className="space-y-1.5">
                {order.map((d) => (
                  <div key={d} className="flex items-center gap-3">
                    <label className="flex w-28 items-center gap-2 text-sm">
                      <input type="checkbox" checked={d in days} onChange={(ev) => { const n = { ...days }; if (ev.target.checked) n[d] = 18 * 60; else delete n[d]; setDays(n); }} /> {DAY_LABELS[d]}
                    </label>
                    {d in days && (
                      <select className="input !w-auto !py-1.5" value={days[d]} onChange={(ev) => setDays({ ...days, [d]: Number(ev.target.value) })}>
                        {times.map((t) => <option key={t} value={t}>{minuteToHHMM(t)}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </Field>
            <Field label="Bắt đầu từ ngày"><input type="date" className="input" value={startDate} min={vnDateIso(new Date())} onChange={(ev) => setStartDate(ev.target.value)} /></Field>
            <Field label="Cảm nhận về buổi học thử (không bắt buộc)"><textarea className="input min-h-16" value={feedback} onChange={(ev) => setFeedback(ev.target.value)} /></Field>
            <Button className="w-full" size="lg" disabled={!Object.keys(days).length} loading={pending} onClick={() => submit(() => post(`/engagements/${e.id}/trial-decision`, {
              continue: true, startDate, feedback: feedback || undefined,
              schedule: Object.entries(days).map(([d, m]) => ({ dayOfWeek: Number(d), startMinute: m })),
            }))}>Xác nhận học tiếp</Button>
          </>
        ) : (
          <>
            <Field label="Điều gì chưa phù hợp?" hint="Chỉ Learnly và gia sư xem được, giúp chúng tôi đề xuất chính xác hơn."><textarea className="input min-h-24" value={feedback} onChange={(ev) => setFeedback(ev.target.value)} /></Field>
            <Button className="w-full" loading={pending} onClick={() => submit(() => post(`/engagements/${e.id}/trial-decision`, { continue: false, feedback }))}>Gửi phản hồi</Button>
          </>
        )}
      </div>
    </Modal>
  );
}

function ReviewModal({ engagementId, existing, onClose, onDone }: { engagementId: string; existing: Review | null; onClose: () => void; onDone: () => void }) {
  const [rating, setRating] = useState(existing?.rating ?? 5);
  const [criteria, setCriteria] = useState<Record<string, number>>(existing?.criteria ?? { expertise: 5, punctuality: 5, communication: 5 });
  const [comment, setComment] = useState(existing?.comment ?? '');
  const { error, pending, submit } = useSubmit(onDone, onClose);
  return (
    <Modal open onClose={onClose} title="Đánh giá gia sư">
      <div className="space-y-4">
        <Alert>{error}</Alert>
        <Field label="Đánh giá chung"><StarInput value={rating} onChange={setRating} /></Field>
        {[['expertise', 'Chuyên môn'], ['punctuality', 'Đúng giờ'], ['communication', 'Trao đổi với phụ huynh']].map(([k, l]) => (
          <div key={k} className="flex items-center justify-between"><span className="text-sm">{l}</span><StarInput value={criteria[k]} onChange={(v) => setCriteria({ ...criteria, [k]: v })} /></div>
        ))}
        <Field label="Nhận xét"><textarea className="input min-h-24" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Con tiến bộ thế nào? Gia sư có điểm gì nổi bật?" /></Field>
        <Button className="w-full" loading={pending} onClick={() => submit(() => post(`/engagements/${engagementId}/review`, { rating, criteria, comment }))}>Gửi đánh giá</Button>
      </div>
    </Modal>
  );
}

function TutorReviewReply({ review, onDone }: { review: Review; onDone: () => void }) {
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="card p-5 text-sm">
      <h3 className="font-semibold">Đánh giá từ phụ huynh</h3>
      <div className="mt-2"><Stars value={review.rating} /></div>
      <p className="mt-1 text-slate-700">{review.comment}</p>
      {review.tutorReply ? <p className="mt-2 rounded-lg bg-slate-50 p-2.5"><b>Bạn đã phản hồi:</b> {review.tutorReply}</p> : review.status === 'PUBLISHED' && (
        <div className="mt-3 space-y-2">
          {error && <Alert>{error}</Alert>}
          <textarea className="input min-h-16" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Phản hồi công khai (1 lần)" />
          <Button size="sm" onClick={async () => { try { await post(`/reviews/${review.id}/reply`, { reply }); onDone(); } catch (e) { setError((e as Error).message); } }}>Gửi phản hồi</Button>
        </div>
      )}
    </div>
  );
}

function AddSessionModal({ e, trial, onClose, onDone }: { e: Detail; trial: boolean; onClose: () => void; onDone: () => void }) {
  const [slot, setSlot] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const { error, pending, submit } = useSubmit(onDone, onClose);
  const value = slot ?? (manual ? new Date(manual).toISOString() : null);
  return (
    <Modal open onClose={onClose} title={trial ? 'Đặt lại giờ học thử' : 'Thêm buổi học (học bù / đổi lịch)'} wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Bên kia sẽ nhận thông báo. Nên thống nhất qua tin nhắn trước khi thêm.</p>
        <Alert>{error}</Alert>
        <FreeSlotPicker tutorId={e.tutor.id} duration={e.sessionMinutes} value={slot} onChange={(v) => { setSlot(v); setManual(''); }} />
        {!trial && (
          <Field label="Hoặc chọn thời gian khác"><input type="datetime-local" className="input" value={manual} onChange={(ev) => { setManual(ev.target.value); setSlot(null); }} /></Field>
        )}
        <Button className="w-full" disabled={!value} loading={pending} onClick={() => submit(() => post(`/engagements/${e.id}/sessions`, { startsAt: value }))}>
          {value ? `Thêm buổi ${formatDateTime(value)}` : 'Chọn thời gian'}
        </Button>
      </div>
    </Modal>
  );
}

export default function Page() {
  return <RequireAuth><Suspense fallback={<Spinner />}><EngagementPage /></Suspense></RequireAuth>;
}

/** Giai đoạn học thử: cho hai bên thấy mình đang ở đâu và điều gì xảy ra tiếp theo. */
function TrialSteps({ isTutor, trialAt }: { isTutor: boolean; trialAt: string | null }) {
  const steps = isTutor
    ? [
        ['Dạy buổi học thử', trialAt ? formatDateTime(trialAt) : 'Thống nhất giờ với phụ huynh'],
        ['Ghi nhận buổi học', 'Ghi lại nội dung đã dạy và nhận xét — phụ huynh dựa vào đó để quyết định'],
        ['Phụ huynh quyết định', 'Phí kết nối chỉ phát sinh nếu phụ huynh học tiếp'],
      ]
    : [
        ['Học thử', trialAt ? formatDateTime(trialAt) : 'Chọn lại giờ học thử'],
        ['Gia sư gửi nhận xét', 'Nội dung đã dạy và đánh giá trình độ của con'],
        ['Bạn quyết định', 'Học tiếp với gia sư, hoặc dừng mà không mất phí với Learnly'],
      ];
  return (
    <ol className="card mb-6 grid gap-4 p-5 sm:grid-cols-3">
      {steps.map(([title, desc], i) => (
        <li key={title} className="flex gap-3">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${i === 0 ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-500'}`}>{i + 1}</span>
          <span>
            <span className={`block font-semibold ${i === 0 ? 'text-slate-900' : 'text-slate-600'}`}>{title}</span>
            <span className="block text-sm text-slate-500">{desc}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
