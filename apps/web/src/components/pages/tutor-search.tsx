'use client';
import { SearchX, SlidersHorizontal } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LABELS, TUTOR_TYPES } from '@learnly/shared';
import { useApi } from '@/lib/hooks';
import type { TutorCardData } from '@/lib/types';
import { ProvinceSelect, TutorCard, WardSelect } from '../domain';
import { useCatalog } from '../providers';
import { Button, ButtonLink, Container, Empty, PageHeader, Spinner } from '../ui';

type Interpreted = Partial<Record<'subjectId' | 'gradeLevelId' | 'mode' | 'tutorType', string | null> & Record<'provinceCode' | 'maxRate', number | null>>;
const RATES = [100_000, 150_000, 200_000, 250_000, 300_000, 400_000, 500_000];
const vnd = (v: number) => `${new Intl.NumberFormat('vi-VN').format(v)}đ`;

export function TutorSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const catalog = useCatalog();
  const [showFilters, setShowFilters] = useState(false);
  const [q, setQ] = useState(params.get('q') ?? '');
  const { data, loading, error } = useApi<{ items: TutorCardData[]; total: number; page: number; pageSize: number; interpreted: Interpreted | null }>(`/tutors?${params.toString()}`);

  const set = (key: string, value: string | number | null | undefined) => {
    const p = new URLSearchParams(params.toString());
    if (value === null || value === undefined || value === '') p.delete(key); else p.set(key, String(value));
    if (key !== 'page') p.delete('page');
    if (key === 'provinceCode') p.delete('wardCode');
    router.push(`${pathname}?${p}`, { scroll: false });
  };
  // Ô lọc hiện cả điều hệ thống tự hiểu từ câu tìm kiếm (người dùng chọn tay thì giá trị tay thắng)
  const interpreted = data?.interpreted ?? null;
  const get = (k: string) => params.get(k) ?? (interpreted?.[k as keyof Interpreted] != null ? String(interpreted[k as keyof Interpreted]) : '');
  const page = Number(params.get('page') ?? 1);
  const mode = get('mode');
  const understood = interpreted ? [
    catalog?.subjects.find((x) => x.id === interpreted.subjectId)?.name,
    catalog?.grades.find((x) => x.id === interpreted.gradeLevelId)?.name,
    interpreted.mode === 'ONLINE' ? 'Online' : interpreted.mode === 'OFFLINE' ? 'Tại nhà' : null,
    catalog?.provinces.find((x) => x.code === interpreted.provinceCode)?.name.replace(/^(Thành phố|Tỉnh) /, ''),
    interpreted.maxRate ? `≤ ${vnd(interpreted.maxRate)}/giờ` : null,
    interpreted.tutorType ? LABELS.tutorType[interpreted.tutorType as (typeof TUTOR_TYPES)[number]] : null,
  ].filter(Boolean) as string[] : [];

  const filters = (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); set('q', q); }}>
        <label className="label">Từ khóa</label>
        <input className="input" placeholder="VD: toán lớp 9, IELTS, sư phạm…" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <div>
        <label className="label">Môn học</label>
        <select className="input" value={get('subjectId')} onChange={(e) => set('subjectId', e.target.value)}>
          <option value="">Tất cả môn</option>
          {catalog?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label">Lớp</label>
        <select className="input" value={get('gradeLevelId')} onChange={(e) => set('gradeLevelId', e.target.value)}>
          <option value="">Tất cả</option>
          {catalog?.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label">Hình thức</label>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-sm">
          {[['', 'Tất cả'], ['ONLINE', 'Online'], ['OFFLINE', 'Tại nhà']].map(([v, l]) => (
            <button key={v} onClick={() => set('mode', v)} className={`rounded-lg py-1.5 font-medium ${mode === v ? 'bg-white shadow-sm' : 'text-slate-600'}`}>{l}</button>
          ))}
        </div>
      </div>
      {mode !== 'ONLINE' && (
        <div className="space-y-2">
          <label className="label !mb-0">Khu vực</label>
          <ProvinceSelect value={get('provinceCode') ? Number(get('provinceCode')) : null} onChange={(v) => set('provinceCode', v)} />
          <WardSelect provinceCode={get('provinceCode') ? Number(get('provinceCode')) : null} value={get('wardCode') ? Number(get('wardCode')) : null} onChange={(v) => set('wardCode', v)} placeholder="Phường/xã (tùy chọn)" />
        </div>
      )}
      <div>
        <label className="label">Học phí tối đa (đ/giờ)</label>
        <select className="input" value={get('maxRate')} onChange={(e) => set('maxRate', e.target.value)}>
          <option value="">Không giới hạn</option>
          {[...new Set([...RATES, ...(get('maxRate') ? [Number(get('maxRate'))] : [])])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{vnd(v)}</option>)}
        </select>
      </div>
      <div>
        <label className="label">Gia sư là</label>
        <select className="input" value={get('tutorType')} onChange={(e) => set('tutorType', e.target.value)}>
          <option value="">Tất cả</option>
          {TUTOR_TYPES.map((t) => <option key={t} value={t}>{LABELS.tutorType[t]}</option>)}
        </select>
      </div>
      {params.toString() && <Button variant="ghost" className="w-full" onClick={() => { setQ(''); router.push(pathname); }}>Xóa bộ lọc</Button>}
    </div>
  );

  return (
    <Container className="py-8">
      <PageHeader
        title="Tìm gia sư"
        subtitle={data ? (
          <span className="flex flex-wrap items-center gap-1.5">
            {data.total} gia sư phù hợp
            {understood.length > 0 && <span className="text-slate-400">· hiểu là</span>}
            {understood.map((u) => <span key={u} className="chip bg-brand-50 text-brand-800">{u}</span>)}
          </span>
        ) : 'Tất cả gia sư đều đã được Learnly xác minh'}
        actions={<ButtonLink href="/phu-huynh/dang-yeu-cau" variant="secondary">Nhờ Learnly đề xuất</ButtonLink>}
      />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside>
          <Button variant="outline" className="mb-3 w-full lg:hidden" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal className="h-4 w-4" /> Bộ lọc</Button>
          <div className={`card p-4 ${showFilters ? '' : 'hidden'} lg:block`}>{filters}</div>
        </aside>
        <div>
          <div className="mb-4 flex items-center justify-end gap-2 text-sm">
            <span className="text-slate-500">Sắp xếp:</span>
            <select className="input !w-auto !py-1.5" value={get('sort') || 'relevance'} onChange={(e) => set('sort', e.target.value)}>
              <option value="relevance">Phù hợp nhất</option>
              <option value="rating">Đánh giá cao</option>
              <option value="price_asc">Học phí thấp → cao</option>
              <option value="price_desc">Học phí cao → thấp</option>
              <option value="newest">Mới tham gia</option>
            </select>
          </div>
          {loading && !data ? <Spinner /> : error ? <Empty title="Không tải được danh sách">{error.message}</Empty> : !data?.items.length ? (
            <Empty title="Chưa có gia sư khớp bộ lọc" icon={<SearchX className="h-10 w-10" />}>
              Thử nới bộ lọc, hoặc <a className="link" href="/phu-huynh/dang-yeu-cau">đăng yêu cầu</a> để gia sư phù hợp chủ động ứng tuyển — Learnly cũng sẽ hỗ trợ tìm giúp bạn.
            </Empty>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                {data.items.map((t) => (
                  <TutorCard key={t.id} t={t}><ButtonLink href={`/gia-su/${t.slug}`} size="sm" variant="secondary">Xem hồ sơ</ButtonLink></TutorCard>
                ))}
              </div>
              {data.total > data.pageSize && (
                <div className="mt-6 flex items-center justify-center gap-3">
                  <Button variant="outline" disabled={page <= 1} onClick={() => set('page', page - 1)}>Trước</Button>
                  <span className="text-sm text-slate-600">Trang {page}/{Math.ceil(data.total / data.pageSize)}</span>
                  <Button variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => set('page', page + 1)}>Sau</Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Container>
  );
}
