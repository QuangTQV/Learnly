'use client';
import { ChevronDown, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { DAY_LABELS, WeeklySlot } from '@learnly/shared';
import { ProvinceSelect, WardSelect, WeeklySlotEditor } from '@/components/domain';
import { AiRequestAssist } from '@/components/pages/ai-helpers';
import { Student, StudentFormModal } from '@/components/pages/student-form';
import { useAuth, useCatalog } from '@/components/providers';
import { PhoneVerifyGate, RequireAuth } from '@/components/require-auth';
import { Alert, Button, Container, Field, PageHeader, Spinner } from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';

/** Khoảng học phí (đ/giờ) — chọn một lần bấm thay cho hai ô từ/đến. */
const BUDGETS = [
  { label: 'Dưới 150k', min: 100_000, max: 150_000 },
  { label: '150–250k', min: 150_000, max: 250_000 },
  { label: '250–400k', min: 250_000, max: 400_000 },
  { label: 'Trên 400k', min: 400_000, max: 700_000 },
] as const;

const DAYS = [1, 2, 3, 4, 5, 6, 0];
const PERIODS = [
  { key: 'sang', label: 'Sáng', hint: '8:00–11:30', start: 480, end: 690 },
  { key: 'chieu', label: 'Chiều', hint: '14:00–17:30', start: 840, end: 1050 },
  { key: 'toi', label: 'Tối', hint: '18:00–21:00', start: 1080, end: 1260 },
] as const;

const chip = (on: boolean) =>
  `rounded-xl border px-3 py-2 text-sm font-medium transition ${on ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 hover:border-slate-300'}`;

function slotsFrom(days: number[], periods: string[]): WeeklySlot[] {
  return days.flatMap((d) => PERIODS.filter((p) => periods.includes(p.key)).map((p) => ({ dayOfWeek: d, startMinute: p.start, endMinute: p.end })));
}

function RequestForm() {
  const { me } = useAuth();
  const catalog = useCatalog();
  const router = useRouter();
  const params = useSearchParams();
  const directTutorId = params.get('tutor');
  const tutorName = params.get('tutorName');
  const students = useApi<Student[]>('/students');
  const selfLearner = !!me?.roles.includes('STUDENT') && !me.roles.includes('PARENT');
  const [addStudent, setAddStudent] = useState(false);
  const [newStudent, setNewStudent] = useState({ fullName: selfLearner ? me?.fullName ?? '' : '', consent: false });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [more, setMore] = useState(false);
  // Lịch học: chọn ngày + buổi (đơn giản) hoặc tự đặt giờ (customSlots).
  const [days, setDays] = useState<number[]>([]);
  const [periods, setPeriods] = useState<string[]>(['toi']);
  const [customSlots, setCustomSlots] = useState<WeeklySlot[] | null>(null);
  const [f, setF] = useState({
    studentId: '', subjectId: params.get('subjectId') ?? '', gradeLevelId: '', goalTagIds: [] as string[], description: '',
    mode: 'EITHER' as 'ONLINE' | 'OFFLINE' | 'EITHER', provinceCode: null as number | null, wardCode: null as number | null, addressDetail: '',
    budgetMin: 150_000, budgetMax: 250_000, sessionsPerWeek: 2, sessionMinutes: 90,
    tutorGenderPref: '' as '' | 'MALE' | 'FEMALE', directMessage: '',
  });

  useEffect(() => {
    if (students.data?.length && !f.studentId) {
      const s = students.data[0];
      setF((x) => ({ ...x, studentId: s.id, gradeLevelId: x.gradeLevelId || s.gradeLevelId }));
    }
  }, [students.data, f.studentId]);

  const slots = customSlots ?? slotsFrom(days, periods);
  const hasStudents = !!students.data?.length;

  const submit = async () => {
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      let studentId = f.studentId;
      if (!hasStudents) {
        if (!newStudent.fullName.trim()) throw Object.assign(new Error('Nhập tên người học'), { issues: [{ path: 'studentName', message: 'Nhập tên người học' }] });
        if (!f.gradeLevelId) throw Object.assign(new Error('Chọn lớp'), { issues: [{ path: 'gradeLevelId', message: 'Chọn lớp' }] });
        const s = await post<Student>('/students', {
          fullName: newStudent.fullName.trim(), relationship: selfLearner ? 'SELF' : 'PARENT', gradeLevelId: f.gradeLevelId, consent: newStudent.consent,
        });
        studentId = s.id;
        setF((x) => ({ ...x, studentId: s.id }));
        students.reload();
      }
      const distinctDays = new Set(slots.map((s) => s.dayOfWeek)).size;
      const res = await post<{ id: string }>('/requests', {
        ...f,
        studentId,
        preferredSlots: slots,
        sessionsPerWeek: Math.max(1, Math.min(f.sessionsPerWeek, distinctDays || f.sessionsPerWeek)),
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
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const budget = BUDGETS.find((b) => b.min === f.budgetMin && b.max === f.budgetMax);

  return (
    <Container className="max-w-2xl py-8">
      <PageHeader
        title={directTutorId ? `Đặt học thử với ${tutorName ?? 'gia sư'}` : 'Tìm gia sư'}
        subtitle={directTutorId ? 'Gia sư xác nhận trong 48 giờ, sau đó bạn chọn giờ học thử. Nếu gia sư bận, Learnly gợi ý gia sư khác.' : 'Miễn phí, khoảng 1 phút. Learnly đề xuất gia sư phù hợp ngay sau khi bạn đăng.'}
      />
      <div className="space-y-4">
        {!directTutorId && <AiRequestAssist onApply={(o) => {
          setF((x) => ({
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
            tutorGenderPref: o.tutorGenderPref ?? x.tutorGenderPref,
          }));
          if (o.preferredSlots.length) setCustomSlots(o.preferredSlots);
        }} />}
        <Alert>{error}</Alert>

        <section className="card space-y-4 p-5">
          {hasStudents ? (
            <Field label="Ai sẽ học?">
                <div className="flex flex-wrap gap-2">
                  {students.data!.map((s) => (
                    <button key={s.id} type="button" aria-pressed={f.studentId === s.id} onClick={() => setF({ ...f, studentId: s.id, gradeLevelId: s.gradeLevelId })} className={chip(f.studentId === s.id)}>
                      {s.fullName}
                    </button>
                  ))}
                  <Button variant="ghost" size="sm" onClick={() => setAddStudent(true)}><Plus className="h-4 w-4" /> Thêm</Button>
                </div>
            </Field>
          ) : (
            <Field label={selfLearner ? 'Tên của bạn' : 'Tên con'} error={fieldErrors.studentName}>
              <input className="input" value={newStudent.fullName} onChange={(e) => setNewStudent({ ...newStudent, fullName: e.target.value })} placeholder="VD: Minh Anh" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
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
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Học ở đâu?</h2>
          <div className="grid grid-cols-3 gap-2">
            {([['EITHER', 'Đều được'], ['OFFLINE', 'Tại nhà'], ['ONLINE', 'Online']] as const).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={f.mode === v} onClick={() => setF({ ...f, mode: v })} className={chip(f.mode === v)}>{l}</button>
            ))}
          </div>
          {f.mode !== 'ONLINE' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tỉnh/thành"><ProvinceSelect value={f.provinceCode} onChange={(v) => setF({ ...f, provinceCode: v, wardCode: null })} /></Field>
              <Field label="Phường/xã" error={fieldErrors.wardCode}><WardSelect provinceCode={f.provinceCode} value={f.wardCode} onChange={(v) => setF({ ...f, wardCode: v })} /></Field>
            </div>
          )}
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">Học được những buổi nào?</h2>
            <button type="button" className="text-sm text-brand-700 hover:underline" onClick={() => setCustomSlots(customSlots ? null : slots)}>
              {customSlots ? 'Chọn nhanh' : 'Tự đặt giờ'}
            </button>
          </div>
          {customSlots ? (
            <WeeklySlotEditor value={customSlots} onChange={setCustomSlots} />
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Ngày trong tuần">
                {DAYS.map((d) => (
                  <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => setDays(toggle(days, d))} className={`${chip(days.includes(d))} px-0`}>
                    {d === 0 ? 'CN' : `T${d + 1}`}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Buổi">
                {PERIODS.map((p) => (
                  <button key={p.key} type="button" aria-pressed={periods.includes(p.key)} onClick={() => setPeriods(toggle(periods, p.key))} className={chip(periods.includes(p.key))}>
                    {p.label}<span className="block text-xs font-normal text-slate-500">{p.hint}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {fieldErrors.preferredSlots && <p className="text-sm text-rose-600">{fieldErrors.preferredSlots}</p>}
          {!customSlots && slots.length > 0 && (
            <p className="text-sm text-slate-500">Rảnh {slots.length} khung giờ/tuần{days.length > 0 && ` · ${days.map((d) => DAY_LABELS[d]).join(', ')}`}. Chọn càng nhiều, càng nhiều gia sư phù hợp.</p>
          )}
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Học phí mỗi giờ</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {BUDGETS.map((b) => (
              <button key={b.label} type="button" aria-pressed={budget === b} onClick={() => setF({ ...f, budgetMin: b.min, budgetMax: b.max })} className={chip(budget === b)}>{b.label}</button>
            ))}
          </div>
          {!budget && <p className="text-sm text-slate-500">Đang dùng khoảng {f.budgetMin / 1000}k–{f.budgetMax / 1000}k/giờ.</p>}
          <p className="text-xs text-slate-500">Tham khảo: sinh viên 120–250k, giáo viên 250–500k. Bạn trả trực tiếp cho gia sư — Learnly không thu phí phụ huynh.</p>
        </section>

        {directTutorId && (
          <section className="card space-y-3 p-5">
            <Field label="Lời nhắn cho gia sư (không bắt buộc)">
              <textarea className="input min-h-20" value={f.directMessage} onChange={(e) => setF({ ...f, directMessage: e.target.value })} placeholder="VD: Chào cô, con em cần ôn thi vào 10, cô có nhận thêm lớp không ạ?" />
            </Field>
          </section>
        )}

        <section className="card p-5">
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex w-full items-center justify-between text-left">
            <span><span className="font-semibold">Thêm chi tiết</span> <span className="text-sm text-slate-500">(không bắt buộc)</span></span>
            <ChevronDown className={`h-5 w-5 text-slate-400 transition ${more ? 'rotate-180' : ''}`} />
          </button>
          {more && (
            <div className="mt-4 space-y-4">
              <Field label="Ghi chú cho gia sư" error={fieldErrors.description} hint="Không ghi số điện thoại/địa chỉ — thông tin liên hệ chỉ chia sẻ sau khi đặt học thử.">
                <textarea className="input min-h-24" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })}
                  placeholder="VD: Con yếu hình học, cần ôn thi vào lớp 10. Mong gia sư kiên nhẫn." />
              </Field>
              <Field label="Mục tiêu">
                <div className="flex flex-wrap gap-2">
                  {catalog?.goals.map((g) => (
                    <button key={g.id} type="button" onClick={() => setF({ ...f, goalTagIds: toggle(f.goalTagIds, g.id).slice(0, 5) })}
                      className={`rounded-full border px-3 py-1 text-sm ${f.goalTagIds.includes(g.id) ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600'}`}>{g.name}</button>
                  ))}
                </div>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Số buổi mỗi tuần">
                  <select className="input" value={f.sessionsPerWeek} onChange={(e) => setF({ ...f, sessionsPerWeek: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} buổi</option>)}
                  </select>
                </Field>
                <Field label="Mỗi buổi">
                  <select className="input" value={f.sessionMinutes} onChange={(e) => setF({ ...f, sessionMinutes: Number(e.target.value) })}>
                    {[60, 90, 120].map((n) => <option key={n} value={n}>{n} phút</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Giới tính gia sư">
                <select className="input" value={f.tutorGenderPref} onChange={(e) => setF({ ...f, tutorGenderPref: e.target.value as '' | 'MALE' | 'FEMALE' })}>
                  <option value="">Không yêu cầu</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="MALE">Nam</option>
                </select>
              </Field>
              {f.mode !== 'ONLINE' && (
                <Field label="Địa chỉ chi tiết" hint="Chỉ gia sư bạn chọn mới thấy, sau khi đặt học thử.">
                  <input className="input" value={f.addressDetail} onChange={(e) => setF({ ...f, addressDetail: e.target.value })} placeholder="Số nhà, ngõ, tòa nhà…" />
                </Field>
              )}
            </div>
          )}
        </section>

        {!hasStudents && (
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input type="checkbox" className="mt-1" checked={newStudent.consent} onChange={(e) => setNewStudent({ ...newStudent, consent: e.target.checked })} />
            {selfLearner ? 'Tôi đồng ý để Learnly dùng thông tin trên để tìm gia sư phù hợp.' : 'Tôi là cha/mẹ/người giám hộ và đồng ý để Learnly dùng thông tin của con để tìm gia sư phù hợp.'}
          </label>
        )}
        <Button size="lg" className="w-full" loading={pending} disabled={hasStudents ? !f.studentId : !newStudent.consent} onClick={submit}>
          {directTutorId ? 'Gửi lời mời học thử' : 'Xem gia sư phù hợp'}
        </Button>
      </div>
      {addStudent && (
        <StudentFormModal open onClose={() => setAddStudent(false)} defaultSelf={selfLearner}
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
