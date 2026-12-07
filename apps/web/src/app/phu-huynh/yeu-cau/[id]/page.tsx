'use client';
import { CheckCircle2, Clock, MessageCircle, RefreshCw, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { LABELS } from '@learnly/shared';
import { FreeSlotPicker, RequestSummary, TutorCard } from '@/components/domain';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, Button, ButtonLink, Container, Empty, Field, Modal, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { formatDateTime, formatVnd, timeAgo } from '@/lib/format';
import type { RequestView, TutorCardData } from '@/lib/types';

interface Application {
  id: string; origin: string; status: string; message: string | null; inviteMessage: string | null; proposedRate: number | null;
  tutorConfirmed: boolean; expiresAt: string | null; createdAt: string; conversationId: string | null;
  engagement: { id: string; status: string } | null; tutor: TutorCardData;
}
interface Detail extends RequestView {
  studentName: string;
  addressDetail: string | null;
  suggestions: { tutor: TutorCardData; score: number; reasons: string[] }[];
  applications: Application[];
}

function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { data, loading, error, reload, setData } = useApi<Detail>(`/requests/${id}`);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [booking, setBooking] = useState<Application | null>(null);
  const [inviting, setInviting] = useState<TutorCardData | null>(null);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setActionError(null);
    try { await fn(); await reload(); } catch (e) { setActionError((e as Error).message); } finally { setBusy(null); }
  };

  if (loading && !data) return <Spinner />;
  if (error || !data) return <Container className="py-10"><Empty title="Không tìm thấy yêu cầu">{error?.message}</Empty></Container>;

  const active = data.applications.filter((a) => a.status === 'PENDING' || a.status === 'ACCEPTED');
  const ready = active.filter((a) => a.status === 'PENDING' && a.tutorConfirmed);
  const waiting = active.filter((a) => a.status === 'PENDING' && !a.tutorConfirmed);
  const accepted = data.applications.find((a) => a.status === 'ACCEPTED');
  const isOpen = data.status === 'OPEN';

  return (
    <Container className="py-8">
      <PageHeader
        title={`${data.subjectName} · ${data.gradeName}`}
        subtitle={<>Cho {data.studentName} · đăng {timeAgo(data.createdAt)} · <Badge color={isOpen ? 'blue' : data.status === 'MATCHED' ? 'green' : 'slate'}>{LABELS.requestStatus[data.status as keyof typeof LABELS.requestStatus]}</Badge></>}
        actions={
          isOpen ? <Button variant="outline" loading={busy === 'cancel'} onClick={() => confirm('Đóng yêu cầu này? Các gia sư đang chờ sẽ được thông báo.') && act('cancel', () => post(`/requests/${id}/cancel`))}>Đóng yêu cầu</Button>
            : ['CANCELLED', 'EXPIRED', 'MATCHED'].includes(data.status) && !(accepted?.engagement && ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'].includes(accepted.engagement.status))
              ? <Button loading={busy === 'reopen'} onClick={() => act('reopen', () => post(`/requests/${id}/reopen`))}><RefreshCw className="h-4 w-4" /> Mở lại & tìm gia sư mới</Button> : null
        }
      />
      {params.get('new') && isOpen && (
        <div className="mb-5"><Alert kind="success">{data.isDirect ? 'Đã gửi lời mời! Gia sư sẽ phản hồi trong 48 giờ — bạn sẽ nhận thông báo ngay khi có phản hồi.' : 'Đã đăng yêu cầu! Dưới đây là các gia sư phù hợp nhất. Các gia sư này cũng đã được thông báo và có thể chủ động ứng tuyển.'}</Alert></div>
      )}
      <div className="mb-5"><Alert>{actionError}</Alert></div>

      {accepted?.engagement && (
        <div className="card mb-6 flex flex-col gap-3 border-emerald-200 bg-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3"><CheckCircle2 className="h-6 w-6 text-emerald-600" /><p className="font-medium text-emerald-900">Bạn đã chọn {accepted.tutor.fullName}. Theo dõi lịch học thử và buổi học trong trang lớp học.</p></div>
          <ButtonLink href={`/lop-hoc/${accepted.engagement.id}`}>Đến lớp học</ButtonLink>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {ready.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><CheckCircle2 className="h-5 w-5 text-emerald-600" /> Gia sư sẵn sàng nhận lớp ({ready.length})</h2>
              <div className="space-y-4">
                {ready.map((a) => (
                  <div key={a.id} className="space-y-3">
                    <TutorCard t={a.tutor}>
                      <div className="flex flex-wrap justify-end gap-2">
                        {a.conversationId && <ButtonLink href={`/tin-nhan?c=${a.conversationId}`} variant="outline" size="sm"><MessageCircle className="h-4 w-4" /> Nhắn tin</ButtonLink>}
                        <Button size="sm" variant="ghost" loading={busy === `decline-${a.id}`} onClick={() => act(`decline-${a.id}`, () => post(`/applications/${a.id}/decline`))}>Không chọn</Button>
                        <Button size="sm" onClick={() => setBooking(a)}>Chọn & đặt học thử</Button>
                      </div>
                    </TutorCard>
                    {(a.message || a.proposedRate) && (
                      <div className="-mt-2 rounded-b-2xl border border-t-0 border-slate-200 bg-slate-50 px-5 py-3 text-sm text-slate-700">
                        <Badge color="brand">{LABELS.applicationOrigin[a.origin as keyof typeof LABELS.applicationOrigin]}</Badge>
                        {a.proposedRate && <span className="ml-2">Học phí đề xuất: <b>{formatVnd(a.proposedRate)}/giờ</b></span>}
                        {a.message && <p className="mt-1.5 whitespace-pre-line italic">“{a.message}”</p>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {waiting.length > 0 && (
            <section>
              <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Clock className="h-5 w-5 text-amber-500" /> Đang chờ gia sư phản hồi ({waiting.length})</h2>
              <div className="card divide-y divide-slate-100">
                {waiting.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 p-4">
                    <Link href={`/gia-su/${a.tutor.slug}`} className="font-medium hover:underline">{a.tutor.fullName}</Link>
                    <span className="text-sm text-slate-500">{a.expiresAt ? `Hạn phản hồi ${formatDateTime(a.expiresAt)}` : ''}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {isOpen && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles className="h-5 w-5 text-brand-600" /> Gia sư phù hợp nhất</h2>
                <Button size="sm" variant="ghost" loading={busy === 'refresh'} onClick={() => act('refresh', async () => setData(await post<Detail>(`/requests/${id}/refresh-suggestions`)))}><RefreshCw className="h-4 w-4" /> Cập nhật</Button>
              </div>
              {data.suggestions.length === 0 ? (
                <Empty title="Chưa có gia sư khớp hoàn toàn">
                  Learnly đã ghi nhận yêu cầu. Gia sư mới phù hợp sẽ được thông báo và có thể ứng tuyển; nếu sau 24 giờ chưa đủ lựa chọn, đội ngũ Learnly sẽ tìm giúp bạn.
                  Bạn cũng có thể thêm khung giờ hoặc nới ngân sách để có nhiều lựa chọn hơn.
                </Empty>
              ) : (
                <div className="space-y-4">
                  {data.suggestions.map((s) => (
                    <div key={s.tutor.id}>
                      <TutorCard t={s.tutor}><Button size="sm" onClick={() => setInviting(s.tutor)}>Mời dạy</Button></TutorCard>
                      <div className="-mt-2 rounded-b-2xl border border-t-0 border-brand-100 bg-brand-50/60 px-5 py-3">
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-brand-800">Vì sao phù hợp</p>
                        <ul className="grid gap-x-4 gap-y-0.5 text-sm text-slate-700 sm:grid-cols-2">{s.reasons.map((r) => <li key={r}>✓ {r}</li>)}</ul>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="card p-5">
            <h3 className="mb-3 font-semibold">Yêu cầu của bạn</h3>
            <RequestSummary r={data} />
            {data.addressDetail && <p className="mt-2 text-sm text-slate-500">Địa chỉ (riêng tư): {data.addressDetail}</p>}
          </div>
        </aside>
      </div>

      {booking && (
        <BookTrialModal app={booking} duration={data.sessionMinutes} onClose={() => setBooking(null)} onBooked={(engagementId) => router.push(`/lop-hoc/${engagementId}?booked=1`)} />
      )}
      {inviting && (
        <InviteModal tutor={inviting} requestId={id} onClose={() => setInviting(null)} onDone={() => { setInviting(null); reload(); }} />
      )}
    </Container>
  );
}

function BookTrialModal({ app, duration, onClose, onBooked }: { app: Application; duration: number; onClose: () => void; onBooked: (id: string) => void }) {
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    if (!slot) return;
    setPending(true);
    setError(null);
    try {
      const res = await post<{ engagementId: string }>(`/applications/${app.id}/accept`, { trialStartsAt: slot });
      onBooked(res.engagementId);
    } catch (e) { setError((e as Error).message); setPending(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Đặt học thử với ${app.tutor.fullName}`} wide>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Chọn một khung giờ trống trong lịch của gia sư (buổi {duration} phút). Sau khi đặt, số điện thoại của hai bên sẽ hiển thị trong trang lớp học.</p>
        <Alert>{error}</Alert>
        <FreeSlotPicker tutorId={app.tutor.id} duration={duration} value={slot} onChange={setSlot} />
        <Button className="w-full" size="lg" disabled={!slot} loading={pending} onClick={submit}>{slot ? `Xác nhận học thử ${formatDateTime(slot)}` : 'Chọn giờ học thử'}</Button>
      </div>
    </Modal>
  );
}

function InviteModal({ tutor, requestId, onClose, onDone }: { tutor: TutorCardData; requestId: string; onClose: () => void; onDone: () => void }) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Mời ${tutor.fullName}`}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Gia sư sẽ nhận được thông báo và xác nhận trong 48 giờ. Bạn có thể mời nhiều gia sư cùng lúc.</p>
        <Alert>{error}</Alert>
        <Field label="Lời nhắn (không bắt buộc)"><textarea className="input min-h-20" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="VD: Con em cần củng cố hình học, cô có thể dạy tối thứ 3 không ạ?" /></Field>
        <Button className="w-full" loading={pending} onClick={async () => {
          setPending(true);
          setError(null);
          try { await post(`/requests/${requestId}/invite`, { tutorId: tutor.id, message: message || undefined }); onDone(); } catch (e) { setError((e as Error).message); setPending(false); }
        }}>Gửi lời mời</Button>
      </div>
    </Modal>
  );
}

export default function Page() {
  return <RequireAuth><Suspense fallback={<Spinner />}><RequestDetail /></Suspense></RequireAuth>;
}
