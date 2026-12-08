'use client';
import { ClipboardList, Pencil, Plus, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { LABELS } from '@learnly/shared';
import { Student, StudentFormModal } from '@/components/pages/student-form';
import { useAuth, useCatalog } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Badge, Button, ButtonLink, Container, Empty, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatDateTime, timeAgo } from '@/lib/format';

interface ReqItem { id: string; status: string; createdAt: string; studentName: string; subjectName: string; gradeName: string; readyApplications: number; waitingApplications: number; isDirect: boolean }
interface EngItem { id: string; status: string; role: string; subjectName: string; gradeName: string; studentName: string; tutorName: string; nextSession: { startsAt: string } | null }

const statusColor: Record<string, 'green' | 'amber' | 'slate' | 'blue'> = { OPEN: 'blue', MATCHED: 'green', CLOSED: 'slate', EXPIRED: 'slate', CANCELLED: 'slate' };

function Dashboard() {
  const { me } = useAuth();
  const catalog = useCatalog();
  const students = useApi<Student[]>('/students');
  const requests = useApi<ReqItem[]>('/requests/mine');
  const engagements = useApi<EngItem[]>('/engagements');
  const [editing, setEditing] = useState<Student | null | undefined>(undefined);
  const myClasses = engagements.data?.filter((e) => e.role === 'parent') ?? [];

  return (
    <Container className="py-8">
      <PageHeader title={`Xin chào, ${me!.fullName.split(' ').pop()}`} subtitle="Theo dõi yêu cầu tìm gia sư và lớp học của gia đình bạn."
        actions={<ButtonLink href="/phu-huynh/dang-yeu-cau"><Plus className="h-4 w-4" /> Đăng yêu cầu tìm gia sư</ButtonLink>} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-3 text-lg font-semibold">Lớp đang học</h2>
            {engagements.loading ? <Spinner /> : !myClasses.length ? (
              <Empty title="Chưa có lớp học">Khi bạn đặt lịch học thử với gia sư, lớp học sẽ xuất hiện ở đây.</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {myClasses.map((e) => (
                  <Link key={e.id} href={`/lop-hoc/${e.id}`} className="card p-4 hover:border-brand-200">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{e.subjectName} · {e.gradeName}</p>
                      <Badge color={e.status === 'ACTIVE' ? 'green' : e.status.startsWith('TRIAL') ? 'amber' : 'slate'}>{LABELS.engagementStatus[e.status as keyof typeof LABELS.engagementStatus]}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{e.studentName} học với {e.tutorName}</p>
                    {e.nextSession && <p className="mt-2 text-sm text-brand-700">Buổi tới: {formatDateTime(e.nextSession.startsAt)}</p>}
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold">Yêu cầu tìm gia sư</h2>
            {requests.loading ? <Spinner /> : !requests.data?.length ? (
              <Empty title="Bạn chưa đăng yêu cầu nào" icon={<ClipboardList className="h-10 w-10" />}>
                Mô tả nhu cầu học của con — Learnly đề xuất gia sư phù hợp ngay lập tức.
                <div className="mt-4"><ButtonLink href="/phu-huynh/dang-yeu-cau">Đăng yêu cầu</ButtonLink></div>
              </Empty>
            ) : (
              <div className="card divide-y divide-slate-100">
                {requests.data.map((r) => (
                  <Link key={r.id} href={`/phu-huynh/yeu-cau/${r.id}`} className="flex flex-col gap-1 p-4 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold">{r.subjectName} · {r.gradeName} <span className="font-normal text-slate-500">— {r.studentName}</span></p>
                      <p className="text-sm text-slate-500">{timeAgo(r.createdAt)}{r.isDirect ? ' · Đặt trực tiếp' : ''}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.readyApplications > 0 && <Badge color="green">{r.readyApplications} gia sư sẵn sàng</Badge>}
                      {r.waitingApplications > 0 && <Badge color="amber">{r.waitingApplications} chờ phản hồi</Badge>}
                      <Badge color={statusColor[r.status]}>{LABELS.requestStatus[r.status as keyof typeof LABELS.requestStatus]}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside>
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Hồ sơ học sinh</h2>
              <Button size="sm" variant="secondary" onClick={() => setEditing(null)}><Plus className="h-4 w-4" /> Thêm</Button>
            </div>
            <div className="mt-3 space-y-2">
              {students.data?.length === 0 && <p className="text-sm text-slate-500">Thêm hồ sơ con (hoặc của bạn) để đăng yêu cầu nhanh hơn.</p>}
              {students.data?.map((s) => (
                <div key={s.id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
                  <UserRound className="h-8 w-8 rounded-full bg-white p-1.5 text-brand-700" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{s.fullName}{s.accountUserId ? ' (bạn)' : ''}</p>
                    <p className="text-xs text-slate-500">{catalog?.grades.find((g) => g.id === s.gradeLevelId)?.name}</p>
                  </div>
                  <button onClick={() => setEditing(s)} className="tap p-1 text-slate-400 hover:text-slate-700" aria-label="Sửa"><Pencil className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
      {editing !== undefined && (
        <StudentFormModal open onClose={() => setEditing(undefined)} student={editing} defaultSelf={me!.roles.includes('STUDENT') && !me!.roles.includes('PARENT')} onSaved={() => students.reload()} />
      )}
    </Container>
  );
}

export default function Page() {
  return <RequireAuth><Dashboard /></RequireAuth>;
}
