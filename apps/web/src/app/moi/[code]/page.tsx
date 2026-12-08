'use client';
import { CalendarDays, CheckCircle2, MapPin, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { formatVnd, LABELS } from '@learnly/shared';
import type { Student } from '@/components/pages/student-form';
import { useAuth, useCatalog } from '@/components/providers';
import { Alert, Avatar, Button, ButtonLink, Container, Empty, Field, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Preview {
  code: string; status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  tutor: { id: string; fullName: string; slug: string | null; avatarUrl: string | null; approved: boolean };
  studentGivenName: string; subjectName: string; gradeName: string; gradeLevelId: string; mode: keyof typeof LABELS.mode;
  hourlyRate: number; sessionMinutes: number; feePerSession: number; scheduleText: string; startDate: string;
  locationNote: string | null; message: string | null; engagementId: string | null;
}

function AcceptForm({ invite }: { invite: Preview }) {
  const router = useRouter();
  const catalog = useCatalog();
  const { me, refresh } = useAuth();
  const students = useApi<Student[]>('/students');
  const [choice, setChoice] = useState<string>('new');
  const [s, setS] = useState({ fullName: '', relationship: 'PARENT', gradeLevelId: invite.gradeLevelId, birthYear: '', schoolName: '', consent: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    // Gợi ý học sinh có tên gọi trùng với lời mời
    const match = students.data?.find((x) => x.fullName.trim().split(/\s+/).pop()?.toLowerCase() === invite.studentGivenName.toLowerCase());
    if (match) setChoice(match.id);
  }, [students.data, invite.studentGivenName]);

  if (!me) return null;
  if (!me.phoneVerified) {
    return <Alert kind="warning">Vui lòng <Link className="link" href={`/xac-minh?next=/moi/${invite.code}`}>xác minh số điện thoại</Link> trước khi vào lớp.</Alert>;
  }
  if (me.id === invite.tutor.id) {
    return <Alert kind="info">Đây là lời mời bạn tạo. Hãy gửi link này cho phụ huynh của học sinh.</Alert>;
  }

  const accept = async () => {
    setPending(true); setError(null);
    try {
      const body = choice === 'new'
        ? { student: { ...s, birthYear: s.birthYear ? Number(s.birthYear) : null, schoolName: s.schoolName || null } }
        : { studentId: choice };
      const r = await post<{ engagementId: string }>(`/invites/${invite.code}/accept`, body);
      await refresh();
      router.push(`/lop-hoc/${r.engagementId}`);
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };

  return (
    <div className="card space-y-4 p-5">
      <h2 className="font-semibold">Học sinh trong lớp này</h2>
      <Alert>{error}</Alert>
      {students.loading ? <Spinner /> : (
        <div className="space-y-2">
          {students.data?.map((st) => (
            <label key={st.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${choice === st.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
              <input type="radio" name="student" checked={choice === st.id} onChange={() => setChoice(st.id)} /> {st.fullName}
            </label>
          ))}
          <label className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${choice === 'new' ? 'border-brand-600 bg-brand-50' : 'border-slate-200'}`}>
            <input type="radio" name="student" checked={choice === 'new'} onChange={() => setChoice('new')} /> Thêm học sinh mới
          </label>
        </div>
      )}
      {choice === 'new' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Họ tên học sinh"><input className="input" value={s.fullName} onChange={(e) => setS({ ...s, fullName: e.target.value })} placeholder={`VD: Nguyễn Văn ${invite.studentGivenName}`} /></Field>
          <Field label="Bạn là">
            <select className="input" value={s.relationship} onChange={(e) => setS({ ...s, relationship: e.target.value })}>
              <option value="PARENT">Phụ huynh</option><option value="RELATIVE">Người thân</option><option value="SELF">Tôi là học viên</option>
            </select>
          </Field>
          <Field label="Lớp">
            <select className="input" value={s.gradeLevelId} onChange={(e) => setS({ ...s, gradeLevelId: e.target.value })}>
              {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </Field>
          <Field label="Trường (không bắt buộc)"><input className="input" value={s.schoolName} onChange={(e) => setS({ ...s, schoolName: e.target.value })} /></Field>
          <label className="flex items-start gap-2 text-sm text-slate-600 sm:col-span-2">
            <input type="checkbox" className="mt-1" checked={s.consent} onChange={(e) => setS({ ...s, consent: e.target.checked })} />
            <span>Tôi đồng ý cung cấp thông tin học sinh cho Learnly và gia sư để phục vụ việc học, theo <Link className="link" href="/chinh-sach-bao-mat" target="_blank">chính sách bảo mật</Link>.</span>
          </label>
        </div>
      )}
      <Button className="w-full" size="lg" loading={pending} disabled={choice === 'new' && (!s.fullName || !s.consent)} onClick={accept}>
        <CheckCircle2 className="h-4 w-4" /> Vào lớp học
      </Button>
      <p className="text-center text-xs text-slate-500">Miễn phí cho phụ huynh. Bạn có thể kết thúc lớp bất cứ lúc nào.</p>
    </div>
  );
}

export default function InvitePage() {
  const { code } = useParams<{ code: string }>();
  const { me, loading: authLoading } = useAuth();
  const { data: invite, loading, error } = useApi<Preview>(`/invites/${code}`);

  if (loading || authLoading) return <Spinner />;
  if (error || !invite) return <Container className="py-12"><Empty title="Không tìm thấy lời mời">Link có thể đã bị nhập sai. Hãy nhờ gia sư gửi lại.</Empty></Container>;

  const next = encodeURIComponent(`/moi/${invite.code}`);
  return (
    <Container className="max-w-2xl py-8">
      <div className="card mb-6 p-6">
        <div className="flex items-center gap-4">
          <Avatar url={invite.tutor.avatarUrl} name={invite.tutor.fullName} size={64} />
          <div>
            <p className="text-sm text-slate-500">Gia sư mời bạn vào lớp trên Learnly</p>
            <h1 className="text-xl font-bold">{invite.tutor.fullName}</h1>
            {invite.tutor.slug && <Link className="link text-sm" href={`/gia-su/${invite.tutor.slug}`}>Xem hồ sơ</Link>}
          </div>
        </div>
        {invite.message && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-slate-700">“{invite.message}”</p>}
        <div className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
          <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" /> <span><b>{invite.subjectName} · {invite.gradeName}</b> cho {invite.studentGivenName}<br />{invite.scheduleText} <span className="text-slate-500">· bắt đầu {formatDate(invite.startDate)}</span></span></p>
          <p className="flex items-start gap-2"><Wallet className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" /> <span>{formatVnd(invite.feePerSession)}/buổi {invite.sessionMinutes} phút<br /><span className="text-slate-500">({formatVnd(invite.hourlyRate)}/giờ)</span></span></p>
          <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" /> <span>{LABELS.mode[invite.mode]}{invite.locationNote ? ` — ${invite.locationNote}` : ''}</span></p>
        </div>
        <ul className="mt-5 space-y-1.5 text-sm text-slate-700">
          <li>✓ Xem lịch học và nhận nhắc lịch trên điện thoại</li>
          <li>✓ Đọc nhận xét của gia sư sau mỗi buổi, báo cáo tiến bộ định kỳ</li>
          <li>✓ Học phí minh bạch từng buổi, chuyển khoản nhanh bằng VietQR</li>
        </ul>
      </div>

      {invite.status !== 'PENDING' ? (
        <Alert kind={invite.status === 'ACCEPTED' ? 'success' : 'warning'}>
          {invite.status === 'ACCEPTED' ? <>Lời mời đã được chấp nhận. {me && invite.engagementId && <Link className="link" href={`/lop-hoc/${invite.engagementId}`}>Vào lớp học</Link>}</>
            : invite.status === 'EXPIRED' ? 'Lời mời đã hết hạn. Hãy nhờ gia sư gửi lời mời mới.' : 'Lời mời đã được gia sư thu hồi.'}
        </Alert>
      ) : me ? <AcceptForm invite={invite} /> : (
        <div className="card space-y-3 p-5 text-center">
          <p className="font-medium">Tạo tài khoản miễn phí để vào lớp (khoảng 1 phút)</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <ButtonLink href={`/dang-ky?role=PARENT&next=${next}`} size="lg">Đăng ký</ButtonLink>
            <ButtonLink href={`/dang-nhap?next=${next}`} variant="outline" size="lg">Tôi đã có tài khoản</ButtonLink>
          </div>
        </div>
      )}
    </Container>
  );
}
