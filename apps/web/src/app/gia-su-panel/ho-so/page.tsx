'use client';
import { CheckCircle2, FileText, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CREDENTIAL_TYPES, LABELS, TUTOR_TYPES, WeeklySlot } from '@learnly/shared';
import { ProvinceSelect, WardMultiSelect, WeeklySlotEditor } from '@/components/domain';
import { AiCvImport, AiProfileWriter, CvImportOutput } from '@/components/pages/ai-helpers';
import { TutorNav } from '@/components/pages/tutor-nav';
import { useAuth, useCatalog } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Avatar, Badge, Button, ButtonLink, Container, Field, PageHeader, Spinner } from '@/components/ui';
import { del, patch, post, put, uploadFile } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { Me } from '@/lib/types';

interface Credential { id: string; type: string; title: string; issuer: string | null; issuedYear: number | null; score: string | null; status: string; rejectReason: string | null }
interface TutorMe {
  status: string; reviewNote: string | null; fullName: string; avatarUrl: string | null;
  headline: string; bio: string; tutorType: string; educationSummary: string; yearsExperience: number; teachesOnline: boolean; teachesOffline: boolean;
  hourlyRate: number; provinceCode: number | null; gender: string | null; birthYear: number | null; isAcceptingStudents: boolean;
  subjects: { subjectId: string; gradeLevelId: string }[]; goalTags: { goalTagId: string }[];
  availability: WeeklySlot[]; areas: { wardCode: number }[]; credentials: Credential[];
  checklist: { key: string; label: string; done: boolean }[];
}

function Section({ title, desc, children, onSave, saving, saved, error }: { title: string; desc?: string; children: React.ReactNode; onSave?: () => void; saving?: boolean; saved?: boolean; error?: string | null }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-slate-500">{desc}</p>}
      <div className="mt-4 space-y-4">{children}</div>
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      {onSave && (
        <div className="mt-5 flex items-center gap-3">
          <Button onClick={onSave} loading={saving}>Lưu</Button>
          {saved && <span className="flex items-center gap-1 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Đã lưu</span>}
        </div>
      )}
    </section>
  );
}

function useSave() {
  const [state, setState] = useState<{ saving: boolean; saved: boolean; error: string | null }>({ saving: false, saved: false, error: null });
  const run = async (fn: () => Promise<unknown>) => {
    setState({ saving: true, saved: false, error: null });
    try { await fn(); setState({ saving: false, saved: true, error: null }); setTimeout(() => setState((s) => ({ ...s, saved: false })), 2500); return true; } catch (e) { setState({ saving: false, saved: false, error: (e as Error).message }); return false; }
  };
  return { ...state, run };
}

function Editor() {
  const { setMe } = useAuth();
  const catalog = useCatalog();
  const { data, loading, setData, reload } = useApi<TutorMe>('/tutor/me');
  const [info, setInfo] = useState<Record<string, unknown> | null>(null);
  const [subjects, setSubjects] = useState<Record<string, string[]>>({});
  const [goals, setGoals] = useState<string[]>([]);
  const [slots, setSlots] = useState<WeeklySlot[]>([]);
  const [wards, setWards] = useState<number[]>([]);
  const [cred, setCred] = useState({ type: 'IDENTITY', title: 'Căn cước công dân', issuer: '', issuedYear: '', score: '', files: [] as { id: string; name: string }[] });
  const [fromCv, setFromCv] = useState(false);
  const sAll = useSave();
  const sInfo = useSave(); const sSubj = useSave(); const sSlots = useSave(); const sAreas = useSave(); const sCred = useSave(); const sSubmit = useSave(); const sAvatar = useSave();

  useEffect(() => {
    if (!data || info) return;
    setInfo({
      headline: data.headline, bio: data.bio, tutorType: data.tutorType, educationSummary: data.educationSummary, yearsExperience: data.yearsExperience,
      teachesOnline: data.teachesOnline, teachesOffline: data.teachesOffline, hourlyRate: data.hourlyRate || 200_000, provinceCode: data.provinceCode,
      gender: data.gender, birthYear: data.birthYear, isAcceptingStudents: data.isAcceptingStudents,
    });
    const map: Record<string, string[]> = {};
    for (const s of data.subjects) (map[s.subjectId] ??= []).push(s.gradeLevelId);
    setSubjects(map);
    setGoals(data.goalTags.map((g) => g.goalTagId));
    setSlots(data.availability.map(({ dayOfWeek, startMinute, endMinute }) => ({ dayOfWeek, startMinute, endMinute })));
    setWards(data.areas.map((a) => a.wardCode));
  }, [data, info]);

  if (loading || !data || !info || !catalog) return <Spinner />;
  const set = (k: string, v: unknown) => setInfo((prev) => ({ ...prev, [k]: v }));
  const editable = data.status !== 'PENDING_REVIEW';
  const allDone = data.checklist.every((c) => c.done);

  // Điền từ CV: chỉ ghi đè ô có thông tin, giữ nguyên phần gia sư đã tự nhập; môn/mục tiêu thì gộp thêm
  const applyCv = (o: CvImportOutput) => {
    setInfo((prev) => ({
      ...prev,
      ...(o.headline && { headline: o.headline }),
      ...(o.bio && { bio: o.bio }),
      tutorType: o.tutorType,
      ...(o.educationSummary && { educationSummary: o.educationSummary }),
      ...(o.yearsExperience != null && { yearsExperience: o.yearsExperience }),
      ...(o.teachesOnline != null && { teachesOnline: o.teachesOnline }),
      ...(o.teachesOffline != null && { teachesOffline: o.teachesOffline }),
      ...(o.provinceCode != null && { provinceCode: o.provinceCode }),
      ...(o.gender && { gender: o.gender }),
      ...(o.birthYear && { birthYear: o.birthYear }),
      ...(o.suggestedHourlyRate && !data.hourlyRate && { hourlyRate: o.suggestedHourlyRate }),
    }));
    setSubjects((prev) => {
      const next = { ...prev };
      for (const x of o.subjects) next[x.subjectId] = [...new Set([...(next[x.subjectId] ?? []), ...x.gradeLevelIds])];
      return next;
    });
    setGoals((prev) => [...new Set([...prev, ...o.goalTagIds])]);
    setFromCv(true);
  };
  const saveAll = () => sAll.run(async () => {
    await put<TutorMe>('/tutor/me', { ...info, birthYear: info.birthYear || null, gender: info.gender || null });
    if (Object.keys(subjects).length) {
      await put<TutorMe>('/tutor/me/subjects', { items: Object.entries(subjects).map(([subjectId, gradeLevelIds]) => ({ subjectId, gradeLevelIds })), goalTagIds: goals });
    }
    await reload();
    setFromCv(false);
  });

  const toggleGrade = (subjectId: string, gradeId: string) => {
    const cur = subjects[subjectId] ?? [];
    const next = cur.includes(gradeId) ? cur.filter((g) => g !== gradeId) : [...cur, gradeId];
    const copy = { ...subjects };
    if (next.length) copy[subjectId] = next; else delete copy[subjectId];
    setSubjects(copy);
  };

  return (
    <Container className="max-w-4xl py-8">
      <PageHeader title="Hồ sơ gia sư" subtitle="Hồ sơ đầy đủ, chân thực giúp phụ huynh tin tưởng và chọn bạn." />
      <TutorNav />
      <div className="space-y-5">
        {data.status === 'REJECTED' && data.reviewNote && <Alert kind="warning"><b>Cần bổ sung:</b> {data.reviewNote}</Alert>}
        {data.status === 'PENDING_REVIEW' && <Alert kind="info">Hồ sơ đang chờ duyệt — bạn vẫn có thể chỉnh lịch rảnh và thông tin cơ bản.</Alert>}

        {editable && <AiCvImport onApply={applyCv} />}
        {fromCv && (
          <div className="sticky z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-white p-4 shadow-lg" style={{ top: '4.5rem' }}>
            <p className="text-sm text-slate-700">Đã điền từ CV — kiểm tra các mục bên dưới.</p>
            <Button onClick={saveAll} loading={sAll.saving}>Lưu tất cả</Button>
            {sAll.error && <div className="w-full"><Alert>{sAll.error}</Alert></div>}
          </div>
        )}
        {sAll.saved && <Alert kind="success">Đã lưu thông tin từ CV. Hãy bổ sung lịch rảnh, giấy tờ xác minh rồi gửi duyệt.</Alert>}

        <Section title="Ảnh đại diện" desc="Ảnh chân dung rõ mặt, nền sáng. Phụ huynh tin tưởng hơn khi thấy rõ gia sư." error={sAvatar.error}>
          <div className="flex items-center gap-4">
            <Avatar url={data.avatarUrl} name={data.fullName} size={88} />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">
              <Upload className="h-4 w-4" /> Tải ảnh lên
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) sAvatar.run(async () => { const up = await uploadFile(f, 'AVATAR'); setMe(await patch<Me>('/auth/me', { avatarFileId: up.id })); await reload(); });
              }} />
            </label>
          </div>
        </Section>

        <Section title="Thông tin giới thiệu" onSave={() => sInfo.run(async () => setData(await put<TutorMe>('/tutor/me', { ...info, birthYear: info.birthYear || null, gender: info.gender || null })))} {...sInfo}>
          <AiProfileWriter onApply={(o) => { set('headline', o.headline); set('bio', o.bio); }} />
          <Field label="Tiêu đề hồ sơ" hint="VD: Gia sư Toán THCS – 3 năm kinh nghiệm ôn thi vào 10"><input className="input" value={info.headline as string} onChange={(e) => set('headline', e.target.value)} /></Field>
          <Field label="Giới thiệu bản thân" hint={`${(info.bio as string).length}/100 ký tự tối thiểu. Kinh nghiệm, phương pháp dạy, thành tích học sinh…`}>
            <textarea className="input min-h-36" value={info.bio as string} onChange={(e) => set('bio', e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bạn là">
              <select className="input" value={info.tutorType as string} onChange={(e) => set('tutorType', e.target.value)}>
                {TUTOR_TYPES.map((t) => <option key={t} value={t}>{LABELS.tutorType[t]}</option>)}
              </select>
            </Field>
            <Field label="Số năm kinh nghiệm dạy"><input className="input" type="number" min={0} max={50} value={info.yearsExperience as number} onChange={(e) => set('yearsExperience', Number(e.target.value))} /></Field>
          </div>
          <Field label="Học vấn / nơi công tác" hint="VD: SV năm 3 ĐH Sư phạm Hà Nội – Sư phạm Toán"><input className="input" value={info.educationSummary as string} onChange={(e) => set('educationSummary', e.target.value)} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Học phí (đ/giờ)"><input className="input" type="number" step={10000} min={50000} value={info.hourlyRate as number} onChange={(e) => set('hourlyRate', Number(e.target.value))} /></Field>
            <Field label="Giới tính">
              <select className="input" value={(info.gender as string) ?? ''} onChange={(e) => set('gender', e.target.value || null)}>
                <option value="">Không hiển thị</option><option value="FEMALE">Nữ</option><option value="MALE">Nam</option>
              </select>
            </Field>
            <Field label="Năm sinh"><input className="input" inputMode="numeric" value={(info.birthYear as number) ?? ''} onChange={(e) => set('birthYear', e.target.value ? Number(e.target.value.replace(/\D/g, '').slice(0, 4)) : null)} /></Field>
          </div>
          <Field label="Tỉnh/thành bạn sống"><ProvinceSelect value={info.provinceCode as number | null} onChange={(v) => set('provinceCode', v)} /></Field>
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2"><input type="checkbox" checked={info.teachesOnline as boolean} onChange={(e) => set('teachesOnline', e.target.checked)} /> Dạy online</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={info.teachesOffline as boolean} onChange={(e) => set('teachesOffline', e.target.checked)} /> Dạy tại nhà học sinh</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={info.isAcceptingStudents as boolean} onChange={(e) => set('isAcceptingStudents', e.target.checked)} /> Đang nhận học viên mới</label>
          </div>
        </Section>

        <Section title="Môn & cấp lớp" desc="Chỉ chọn những cấp lớp bạn tự tin dạy tốt." onSave={() => sSubj.run(async () => setData(await put<TutorMe>('/tutor/me/subjects', {
          items: Object.entries(subjects).map(([subjectId, gradeLevelIds]) => ({ subjectId, gradeLevelIds })), goalTagIds: goals,
        })))} {...sSubj}>
          {catalog.subjects.map((s) => (
            <div key={s.id} className="rounded-xl border border-slate-200 p-3">
              <p className="mb-2 font-medium">{s.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {catalog.grades.map((g) => (
                  <button key={g.id} type="button" onClick={() => toggleGrade(s.id, g.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${subjects[s.id]?.includes(g.id) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-600 hover:border-brand-300'}`}>{g.name}</button>
                ))}
              </div>
            </div>
          ))}
          <Field label="Thế mạnh / mục tiêu bạn có kinh nghiệm">
            <div className="flex flex-wrap gap-2">
              {catalog.goals.map((g) => (
                <button key={g.id} type="button" onClick={() => setGoals(goals.includes(g.id) ? goals.filter((x) => x !== g.id) : [...goals, g.id])}
                  className={`rounded-full border px-3 py-1 text-sm ${goals.includes(g.id) ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600'}`}>{g.name}</button>
              ))}
            </div>
          </Field>
        </Section>

        <Section title="Lịch rảnh trong tuần" desc="Phụ huynh chỉ đặt được giờ học thử trong các khung giờ này. Cập nhật thường xuyên để không bị đặt trùng." onSave={() => sSlots.run(async () => setData(await put<TutorMe>('/tutor/me/availability', { slots })))} {...sSlots}>
          <WeeklySlotEditor value={slots} onChange={setSlots} />
        </Section>

        {(info.teachesOffline as boolean) && (
          <Section title="Khu vực dạy tại nhà" desc="Chọn các phường/xã bạn có thể di chuyển tới. Lưu thông tin giới thiệu trước nếu vừa đổi tỉnh/thành." onSave={() => sAreas.run(async () => setData(await put<TutorMe>('/tutor/me/areas', { wardCodes: wards })))} {...sAreas}>
            <WardMultiSelect provinceCode={data.provinceCode} value={wards} onChange={setWards} />
          </Section>
        )}

        <Section title="Giấy tờ xác minh" desc="Bắt buộc: CCCD + ít nhất một bằng cấp, thẻ sinh viên hoặc chứng chỉ. Chỉ đội ngũ Learnly xem được; ảnh CCCD tự động xóa 30 ngày sau khi xác minh." error={sCred.error}>
          {data.credentials.length > 0 && (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {data.credentials.map((c) => (
                <div key={c.id} className="flex items-center gap-3 p-3">
                  <FileText className="h-5 w-5 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{c.title} <span className="text-sm font-normal text-slate-500">· {LABELS.credentialType[c.type as keyof typeof LABELS.credentialType]}{c.score ? ` · ${c.score}` : ''}</span></p>
                    {c.rejectReason && <p className="text-sm text-rose-600">{c.rejectReason}</p>}
                  </div>
                  <Badge color={c.status === 'VERIFIED' ? 'green' : c.status === 'REJECTED' ? 'red' : 'amber'}>{LABELS.credentialStatus[c.status as keyof typeof LABELS.credentialStatus]}</Badge>
                  {c.status !== 'VERIFIED' && <button onClick={() => sCred.run(async () => setData(await del<TutorMe>(`/tutor/me/credentials/${c.id}`)))} className="tap p-1 text-slate-400 hover:text-rose-600" aria-label="Xóa"><Trash2 className="h-4 w-4" /></button>}
                </div>
              ))}
            </div>
          )}
          <div className="space-y-3 rounded-xl bg-slate-50 p-4">
            <p className="font-medium">Thêm giấy tờ</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <select className="input" value={cred.type} onChange={(e) => setCred({ ...cred, type: e.target.value, title: e.target.value === 'IDENTITY' ? 'Căn cước công dân' : '' })}>
                {CREDENTIAL_TYPES.map((t) => <option key={t} value={t}>{LABELS.credentialType[t]}</option>)}
              </select>
              <input className="input" placeholder="Tên giấy tờ (VD: Bằng cử nhân Sư phạm Toán)" value={cred.title} onChange={(e) => setCred({ ...cred, title: e.target.value })} />
              {cred.type !== 'IDENTITY' && <>
                <input className="input" placeholder="Nơi cấp (không bắt buộc)" value={cred.issuer} onChange={(e) => setCred({ ...cred, issuer: e.target.value })} />
                <div className="grid grid-cols-2 gap-2">
                  <input className="input" placeholder="Năm cấp" inputMode="numeric" value={cred.issuedYear} onChange={(e) => setCred({ ...cred, issuedYear: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                  <input className="input" placeholder="Điểm (IELTS 7.5…)" value={cred.score} onChange={(e) => setCred({ ...cred, score: e.target.value })} />
                </div>
              </>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cred.files.map((f) => <Badge key={f.id} color="brand">{f.name}</Badge>)}
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
                <Upload className="h-4 w-4" /> {cred.type === 'IDENTITY' ? 'Ảnh mặt trước/sau' : 'Ảnh hoặc PDF'}
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) sCred.run(async () => { const up = await uploadFile(f, 'CREDENTIAL'); setCred((c) => ({ ...c, files: [...c.files, { id: up.id, name: f.name }] })); });
                  e.target.value = '';
                }} />
              </label>
            </div>
            <Button variant="secondary" disabled={!cred.files.length || !cred.title} loading={sCred.saving} onClick={() => sCred.run(async () => {
              setData(await post<TutorMe>('/tutor/me/credentials', { type: cred.type, title: cred.title, issuer: cred.issuer || null, issuedYear: cred.issuedYear ? Number(cred.issuedYear) : null, score: cred.score || null, fileIds: cred.files.map((f) => f.id) }));
              setCred({ type: 'DEGREE', title: '', issuer: '', issuedYear: '', score: '', files: [] });
            })}>Thêm giấy tờ</Button>
          </div>
        </Section>

        {editable && data.status !== 'APPROVED' && data.status !== 'SUSPENDED' && (
          <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">{allDone ? 'Hồ sơ đã đủ thông tin!' : 'Hoàn thiện các mục còn thiếu để gửi duyệt'}</p>
              {!allDone && <p className="text-sm text-slate-500">Còn thiếu: {data.checklist.filter((c) => !c.done).map((c) => c.label.toLowerCase()).join(', ')}</p>}
              {sSubmit.error && <p className="mt-1 text-sm text-rose-600">{sSubmit.error}</p>}
            </div>
            <div className="flex gap-2">
              {!data.checklist.find((c) => c.key === 'phone')?.done && <ButtonLink href="/xac-minh?next=/gia-su-panel/ho-so" variant="outline">Xác minh SĐT</ButtonLink>}
              <Button size="lg" disabled={!allDone} loading={sSubmit.saving} onClick={() => sSubmit.run(async () => setData(await post<TutorMe>('/tutor/me/submit')))}>Gửi duyệt hồ sơ</Button>
            </div>
          </div>
        )}
      </div>
    </Container>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Editor /></RequireAuth>; }
