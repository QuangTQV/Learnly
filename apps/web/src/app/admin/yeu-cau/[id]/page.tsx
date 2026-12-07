'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { RequestSummary, TutorCard } from '@/components/domain';
import { AdminShell } from '@/components/pages/admin-nav';
import { Alert, Badge, Button, PageHeader, Spinner } from '@/components/ui';
import { post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RequestView, TutorCardData } from '@/lib/types';

const REJECT: Record<string, string> = { grade: 'Không dạy cấp lớp này', mode: 'Không dạy hình thức/khu vực này', budget: 'Học phí vượt ngân sách >20%', gender: 'Khác giới tính yêu cầu', schedule: 'Lịch rảnh không khớp' };

interface Detail extends RequestView {
  parent: { fullName: string; phone: string }; studentName: string; addressDetail: string | null;
  applications: { id: string; tutorName: string; origin: string; status: string; tutorConfirmed: boolean }[];
  candidates: { tutor?: TutorCardData; eligible: boolean; rejectReason?: string; score: number; reasons: string[] }[];
}

function RequestAdmin() {
  const { id } = useParams<{ id: string }>();
  const { data, reload } = useApi<Detail>(`/admin/requests/${id}`);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  if (!data) return <Spinner />;
  const propose = async (tutorId: string) => {
    const message = prompt('Ghi chú cho phụ huynh và gia sư (không bắt buộc):') ?? undefined;
    try { await post(`/admin/requests/${id}/propose`, { tutorId, message: message || undefined }); setMsg({ kind: 'success', text: 'Đã đề xuất. Gia sư cần xác nhận trong 48 giờ.' }); reload(); } catch (e) { setMsg({ kind: 'error', text: (e as Error).message }); }
  };
  return (
    <>
      <PageHeader title={`${data.subjectName} · ${data.gradeName}`} subtitle={`Phụ huynh ${data.parent.fullName} (${'0' + data.parent.phone.replace(/^\+84/, '')}) · học sinh ${data.studentName}`} />
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <h2 className="font-semibold">Ứng viên ({data.candidates.length}) — gia sư đã duyệt dạy đúng môn & lớp</h2>
          {data.candidates.map((c) => c.tutor && (
            <div key={c.tutor.id}>
              <TutorCard t={c.tutor}><Button size="sm" variant={c.eligible ? 'primary' : 'outline'} onClick={() => propose(c.tutor!.id)}>Đề xuất</Button></TutorCard>
              <div className={`-mt-2 rounded-b-2xl border border-t-0 px-5 py-2.5 text-sm ${c.eligible ? 'border-emerald-100 bg-emerald-50' : 'border-rose-100 bg-rose-50'}`}>
                {c.eligible ? <>Phù hợp {Math.round(c.score * 100)}% — {c.reasons.slice(0, 3).join(' · ')}</> : <>Không khớp: {REJECT[c.rejectReason ?? ''] ?? c.rejectReason} (vẫn có thể đề xuất nếu đã trao đổi)</>}
              </div>
            </div>
          ))}
        </div>
        <aside className="space-y-4">
          <div className="card p-5"><RequestSummary r={data} />{data.addressDetail && <p className="mt-2 text-sm text-slate-500">Địa chỉ: {data.addressDetail}</p>}</div>
          <div className="card p-5">
            <h3 className="mb-2 font-semibold">Đã mời / ứng tuyển</h3>
            {data.applications.length === 0 ? <p className="text-sm text-slate-500">Chưa có</p> : data.applications.map((a) => (
              <p key={a.id} className="text-sm">{a.tutorName} · <Badge>{LABELS.applicationOrigin[a.origin as keyof typeof LABELS.applicationOrigin]}</Badge> <Badge color={a.tutorConfirmed ? 'green' : 'amber'}>{a.status === 'PENDING' ? (a.tutorConfirmed ? 'Sẵn sàng' : 'Chờ gia sư') : LABELS.applicationStatus[a.status as keyof typeof LABELS.applicationStatus]}</Badge></p>
            ))}
          </div>
        </aside>
      </div>
    </>
  );
}

export default function Page() { return <AdminShell><RequestAdmin /></AdminShell>; }
