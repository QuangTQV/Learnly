'use client';
import { Info, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { formatVnd, WeeklySlot } from '@learnly/shared';
import { ProvinceSelect, WardSelect, WeeklySlotEditor } from '@/components/domain';
import { AiRequestAssist } from '@/components/pages/ai-helpers';
import { Student, StudentFormModal } from '@/components/pages/student-form';
import { useAuth, useCatalog } from '@/components/providers';
import { PhoneVerifyGate, RequireAuth } from '@/components/require-auth';
import { Alert, Button, Container, Field, PageHeader, Spinner } from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';

const BUDGETS = [100_000, 150_000, 200_000, 250_000, 300_000, 400_000, 500_000, 700_000];

function RequestForm() {
  const { me } = useAuth();
  const catalog = useCatalog();
  const router = useRouter();
  const params = useSearchParams();
  const directTutorId = params.get('tutor');
  const tutorName = params.get('tutorName');
  const students = useApi<Student[]>('/students');
  const [addStudent, setAddStudent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [f, setF] = useState({
    studentId: '', subjectId: params.get('subjectId') ?? '', gradeLevelId: '', goalTagIds: [] as string[], description: '',
    mode: 'EITHER' as 'ONLINE' | 'OFFLINE' | 'EITHER', provinceCode: null as number | null, wardCode: null as number | null, addressDetail: '',
    budgetMin: 150_000, budgetMax: 250_000, sessionsPerWeek: 2, sessionMinutes: 90, preferredSlots: [] as WeeklySlot[],
    tutorGenderPref: '' as '' | 'MALE' | 'FEMALE', directMessage: '',
  });

  useEffect(() => {
    if (students.data?.length && !f.studentId) {
      const s = students.data[0];
      setF((x) => ({ ...x, studentId: s.id, gradeLevelId: x.gradeLevelId || s.gradeLevelId }));
    }
  }, [students.data, f.studentId]);

  const submit = async () => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await post<{ id: string }>('/requests', {
        ...f,
        provinceCode: f.mode === 'ONLINE' ? null : f.provinceCode,
        wardCode: f.mode === 'ONLINE' ? null : f.wardCode,
        addressDetail: f.addressDetail || null,
        tutorGenderPref: f.tutorGenderPref || null,
        directTutorId: directTutorId || null,
        directMessage: f.directMessage || null,
      });
      router.push(`/phu-huynh/yeu-cau/${res.id}?new=1`);
    } catch (e) {
      const err = e as ApiError;
      setError(err.message);
      setFieldErrors(Object.fromEntries((err.issues ?? []).map((i) => [i.path, i.message])));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { setPending(false); }
  };

  if (students.loading) return <Spinner />;
  const toggleGoal = (id: string) => setF({ ...f, goalTagIds: f.goalTagIds.includes(id) ? f.goalTagIds.filter((g) => g !== id) : [...f.goalTagIds, id].slice(0, 5) });

  return (
    <Container className="max-w-3xl py-8">
      <PageHeader
        title={directTutorId ? `Đặt học thử với ${tutorName ?? 'gia sư'}` : 'Đăng yêu cầu tìm gia sư'}
        subtitle={directTutorId ? 'Gia sư sẽ xác nhận trong 48 giờ, sau đó bạn chọn giờ học thử. Nếu gia sư bận, Learnly tự động gợi ý gia sư khác.' : 'Miễn phí. Mô tả càng rõ, đề xuất càng chính xác.'}
      />
      <div className="space-y-5">
        {!directTutorId && <AiRequestAssist onApply={(o) => setF((x) => ({
          ...x,
          subjectId: o.subjectId ?? x.subjectId,
          gradeLevelId: o.gradeLevelId ?? x.gradeLevelId,
          goalTagIds: o.goalTagIds.length ? o.goalTagIds : x.goalTagIds,
          description: o.description || x.description,
          mode: o.mode ?? x.mode,
          sessionsPerWeek: o.sessionsPerWeek ?? x.sessionsPerWeek,
          sessionMinutes: o.sessionMinutes ?? x.sessionMinutes,
          budgetMin: o.budgetMin ?? x.budgetMin,
          budgetMax: o.budgetMax ?? x.budgetMax,
          preferredSlots: o.preferredSlots.length ? o.preferredSlots : x.preferredSlots,
          tutorGenderPref: o.tutorGenderPref ?? x.tutorGenderPref,
        }))} />}
        <Alert>{error}</Alert>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">1. Ai sẽ học?</h2>
          {students.data?.length ? (
            <div className="flex flex-wrap gap-2">
              {students.data.map((s) => (
                <button key={s.id} type="button" onClick={() => setF({ ...f, studentId: s.id, gradeLevelId: s.gradeLevelId })}
                  className={`rounded-xl border px-4 py-2 text-sm font-medium ${f.studentId === s.id ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200'}`}>
                  {s.fullName}
                </button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => setAddStudent(true)}><Plus className="h-4 w-4" /> Thêm</Button>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 p-4 text-sm">
              <p className="text-slate-600">Tạo hồ sơ học sinh trước (chỉ mất 30 giây).</p>
              <Button className="mt-3" size="sm" onClick={() => setAddStudent(true)}><Plus className="h-4 w-4" /> Tạo hồ sơ học sinh</Button>
            </div>
          )}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">2. Học gì?</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Môn học" error={fieldErrors.subjectId}>
              <select className="input" value={f.subjectId} onChange={(e) => setF({ ...f, subjectId: e.target.value })}>
                <option value="">Chọn môn</option>
                {catalog?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Lớp" error={fieldErrors.gradeLevelId}>
              <select className="input" value={f.gradeLevelId} onChange={(e) => setF({ ...f, gradeLevelId: e.target.value })}>
                <option value="">Chọn lớp</option>
                {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Mục tiêu (chọn tối đa 5)">
            <div className="flex flex-wrap gap-2">
              {catalog?.goals.map((g) => (
                <button key={g.id} type="button" onClick={() => toggleGoal(g.id)}
                  className={`rounded-full border px-3 py-1 text-sm ${f.goalTagIds.includes(g.id) ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600'}`}>{g.name}</button>
              ))}
            </div>
          </Field>
          <Field label="Mô tả tình hình và mong muốn" error={fieldErrors.description} hint="Đừng ghi số điện thoại hay địa chỉ ở đây — thông tin liên hệ chỉ được chia sẻ sau khi đặt lịch học thử.">
            <textarea className="input min-h-28" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })}
              placeholder="VD: Con học lớp 9, điểm hình học khoảng 5, cần ôn thi vào lớp 10 công lập. Mong gia sư kiên nhẫn, giao bài tập về nhà đều đặn." />
          </Field>
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">3. Học ở đâu?</h2>
          <div className="grid grid-cols-3 gap-2">
            {([['EITHER', 'Online hoặc tại nhà'], ['OFFLINE', 'Tại nhà'], ['ONLINE', 'Online']] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={f.mode === v} onClick={() => setF({ ...f, mode: v })} className={`rounded-xl border py-2.5 text-sm font-medium ${f.mode === v ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200'}`}>{l}</button>
            ))}
          </div>
          {f.mode !== 'ONLINE' && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tỉnh/thành"><ProvinceSelect value={f.provinceCode} onChange={(v) => setF({ ...f, provinceCode: v, wardCode: null })} /></Field>
                <Field label="Phường/xã" error={fieldErrors.wardCode}><WardSelect provinceCode={f.provinceCode} value={f.wardCode} onChange={(v) => setF({ ...f, wardCode: v })} /></Field>
              </div>
              <Field label="Địa chỉ chi tiết (không bắt buộc)" hint="Chỉ hiển thị cho gia sư bạn đã chọn, sau khi đặt lịch học thử.">
                <input className="input" value={f.addressDetail} onChange={(e) => setF({ ...f, addressDetail: e.target.value })} placeholder="Số nhà, ngõ, tòa nhà…" />
              </Field>
            </>
          )}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">4. Lịch học & ngân sách</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Số buổi mỗi tuần">
              <select className="input" value={f.sessionsPerWeek} onChange={(e) => setF({ ...f, sessionsPerWeek: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} buổi</option>)}
              </select>
            </Field>
            <Field label="Thời lượng mỗi buổi">
              <select className="input" value={f.sessionMinutes} onChange={(e) => setF({ ...f, sessionMinutes: Number(e.target.value) })}>
                {[60, 90, 120].map((n) => <option key={n} value={n}>{n} phút</option>)}
              </select>
            </Field>
          </div>
          <Field label="Các khung giờ có thể học" error={fieldErrors.preferredSlots} hint="Chọn càng nhiều khung giờ, càng nhiều gia sư phù hợp.">
            <WeeklySlotEditor value={f.preferredSlots} onChange={(v) => setF({ ...f, preferredSlots: v })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Học phí từ (đ/giờ)">
              <select className="input" value={f.budgetMin} onChange={(e) => setF({ ...f, budgetMin: Number(e.target.value), budgetMax: Math.max(f.budgetMax, Number(e.target.value)) })}>
                {BUDGETS.map((b) => <option key={b} value={b}>{formatVnd(b)}</option>)}
              </select>
            </Field>
            <Field label="đến (đ/giờ)" error={fieldErrors.budgetMax}>
              <select className="input" value={f.budgetMax} onChange={(e) => setF({ ...f, budgetMax: Number(e.target.value) })}>
                {BUDGETS.filter((b) => b >= f.budgetMin).map((b) => <option key={b} value={b}>{formatVnd(b)}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Mong muốn giới tính gia sư">
            <select className="input" value={f.tutorGenderPref} onChange={(e) => setF({ ...f, tutorGenderPref: e.target.value as '' | 'MALE' | 'FEMALE' })}>
              <option value="">Không yêu cầu</option>
              <option value="FEMALE">Nữ</option>
              <option value="MALE">Nam</option>
            </select>
          </Field>
          <p className="flex gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            Học phí tham khảo tại thành phố lớn: sinh viên 120–250k/giờ, giáo viên 250–500k/giờ. Bạn trả học phí trực tiếp cho gia sư — Learnly không thu phí phụ huynh.
          </p>
        </section>

        {directTutorId && (
          <section className="card space-y-3 p-5">
            <h2 className="font-semibold">5. Lời nhắn cho gia sư</h2>
            <textarea className="input min-h-20" value={f.directMessage} onChange={(e) => setF({ ...f, directMessage: e.target.value })} placeholder="VD: Chào cô, con em cần ôn thi vào 10, cô có nhận thêm lớp không ạ?" />
          </section>
        )}

        <Button size="lg" className="w-full" loading={pending} disabled={!f.studentId} onClick={submit}>
          {directTutorId ? 'Gửi lời mời học thử' : 'Đăng yêu cầu & xem gia sư phù hợp'}
        </Button>
      </div>
      {addStudent && (
        <StudentFormModal open onClose={() => setAddStudent(false)} defaultSelf={me!.roles.includes('STUDENT') && !me!.roles.includes('PARENT')}
          onSaved={(s) => { students.reload(); setF((x) => ({ ...x, studentId: s.id, gradeLevelId: s.gradeLevelId })); }} />
      )}
    </Container>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <PhoneVerifyGate><Suspense fallback={<Spinner />}><RequestForm /></Suspense></PhoneVerifyGate>
    </RequireAuth>
  );
}
