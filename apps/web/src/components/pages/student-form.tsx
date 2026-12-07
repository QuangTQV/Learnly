'use client';
import { useState } from 'react';
import { post, patch } from '@/lib/api';
import { useCatalog } from '../providers';
import { Alert, Button, Field, Modal } from '../ui';

export interface Student { id: string; fullName: string; birthYear: number | null; gradeLevelId: string; schoolName: string | null; learningNotes: string | null; accountUserId: string | null }

export function StudentFormModal({ open, onClose, onSaved, student, defaultSelf }: { open: boolean; onClose: () => void; onSaved: (s: Student) => void; student?: Student | null; defaultSelf?: boolean }) {
  const catalog = useCatalog();
  const [form, setForm] = useState({
    fullName: student?.fullName ?? '', relationship: student?.accountUserId || defaultSelf ? 'SELF' : 'PARENT',
    birthYear: student?.birthYear?.toString() ?? '', gradeLevelId: student?.gradeLevelId ?? '', schoolName: student?.schoolName ?? '',
    learningNotes: student?.learningNotes ?? '', consent: !!student,
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const body = { ...form, birthYear: form.birthYear ? Number(form.birthYear) : null, schoolName: form.schoolName || null, learningNotes: form.learningNotes || null };
      const saved = student ? await patch<Student>(`/students/${student.id}`, body) : await post<Student>('/students', body);
      onSaved(saved);
      onClose();
    } catch (e) { setError((e as Error).message); } finally { setPending(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={student ? 'Sửa hồ sơ học sinh' : 'Thêm hồ sơ học sinh'}>
      <div className="space-y-4">
        <Alert>{error}</Alert>
        {!student && (
          <div className="grid grid-cols-2 gap-2">
            {[['PARENT', 'Con của tôi'], ['SELF', 'Chính tôi']].map(([v, l]) => (
              <button key={v} type="button" aria-pressed={form.relationship === v} onClick={() => setForm({ ...form, relationship: v })} className={`rounded-xl border py-2 text-sm font-medium ${form.relationship === v ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200'}`}>{l}</button>
            ))}
          </div>
        )}
        <Field label="Họ và tên"><input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Lớp / trình độ">
            <select className="input" value={form.gradeLevelId} onChange={(e) => setForm({ ...form, gradeLevelId: e.target.value })}>
              <option value="">Chọn</option>
              {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </Field>
          <Field label="Năm sinh (không bắt buộc)"><input className="input" inputMode="numeric" value={form.birthYear} onChange={(e) => setForm({ ...form, birthYear: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Field>
        </div>
        <Field label="Trường (không bắt buộc)"><input className="input" value={form.schoolName} onChange={(e) => setForm({ ...form, schoolName: e.target.value })} /></Field>
        <Field label="Tình hình học tập (không bắt buộc)" hint="Chỉ hiển thị cho gia sư đã nhận lớp — giúp gia sư chuẩn bị tốt hơn."><textarea className="input min-h-20" value={form.learningNotes} onChange={(e) => setForm({ ...form, learningNotes: e.target.value })} placeholder="VD: Mất gốc hình học, ngại hỏi bài…" /></Field>
        {!student && (
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input type="checkbox" className="mt-1" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
            {form.relationship === 'SELF' ? 'Tôi đồng ý để Learnly xử lý thông tin trên nhằm tìm gia sư phù hợp.' : 'Tôi là cha/mẹ/người giám hộ và đồng ý để Learnly xử lý thông tin của con nhằm tìm gia sư phù hợp.'}
          </label>
        )}
        <Button className="w-full" loading={pending} disabled={!form.consent} onClick={submit}>Lưu</Button>
      </div>
    </Modal>
  );
}
