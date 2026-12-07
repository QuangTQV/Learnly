'use client';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useCatalog } from '../providers';
import { Button } from '../ui';

export function HeroSearch() {
  const catalog = useCatalog();
  const router = useRouter();
  const [subjectId, setSubject] = useState('');
  const [gradeLevelId, setGrade] = useState('');
  const [provinceCode, setProvince] = useState('');
  const go = () => {
    const p = new URLSearchParams();
    if (subjectId) p.set('subjectId', subjectId);
    if (gradeLevelId) p.set('gradeLevelId', gradeLevelId);
    if (provinceCode) p.set('provinceCode', provinceCode);
    router.push(`/gia-su?${p}`);
  };
  return (
    <div className="card grid gap-2 p-2 shadow-lg sm:grid-cols-[1fr_1fr_1fr_auto]">
      <select className="input border-0 bg-slate-50" value={subjectId} onChange={(e) => setSubject(e.target.value)} aria-label="Môn học">
        <option value="">Môn học</option>
        {catalog?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select className="input border-0 bg-slate-50" value={gradeLevelId} onChange={(e) => setGrade(e.target.value)} aria-label="Cấp lớp">
        <option value="">Lớp</option>
        {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
      <select className="input border-0 bg-slate-50" value={provinceCode} onChange={(e) => setProvince(e.target.value)} aria-label="Khu vực">
        <option value="">Tỉnh/thành (hoặc online)</option>
        {catalog?.provinces.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
      </select>
      <Button onClick={go} size="lg"><Search className="h-5 w-5" /> Tìm gia sư</Button>
    </div>
  );
}
