'use client';
import { GraduationCap } from 'lucide-react';
import Link from 'next/link';
import { LABELS } from '@learnly/shared';
import { useAuth } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Avatar, Badge, ButtonLink, Container, Empty, PageHeader, Spinner } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatDateTime, formatVnd } from '@/lib/format';

interface Item { id: string; status: string; role: 'tutor' | 'parent'; subjectName: string; gradeName: string; studentName: string; tutorName: string; tutorAvatarUrl: string | null; nextSession: { startsAt: string } | null; hourlyRate: number }

function List() {
  const { data, loading } = useApi<Item[]>('/engagements');
  const { me } = useAuth();
  const isTutor = !!me?.roles.includes('TUTOR');
  if (loading) return <Spinner />;
  const live = data?.filter((e) => ['TRIAL_SCHEDULED', 'TRIAL_COMPLETED', 'ACTIVE', 'PAUSED'].includes(e.status)) ?? [];
  const past = data?.filter((e) => !live.includes(e)) ?? [];
  const row = (e: Item) => (
    <Link key={e.id} href={`/lop-hoc/${e.id}`} className="card flex items-center gap-4 p-4 hover:border-brand-200">
      <Avatar url={e.role === 'parent' ? e.tutorAvatarUrl : null} name={e.role === 'parent' ? e.tutorName : e.studentName} size={48} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="font-semibold">{e.subjectName} · {e.gradeName}</p>
          <Badge color={e.status === 'ACTIVE' ? 'green' : e.status.startsWith('TRIAL') ? 'amber' : 'slate'}>{LABELS.engagementStatus[e.status as keyof typeof LABELS.engagementStatus]}</Badge>
        </div>
        <p className="text-sm text-slate-600">{e.role === 'parent' ? `${e.studentName} học với ${e.tutorName}` : `Học sinh: ${e.studentName} · ${formatVnd(e.hourlyRate)}/giờ`}</p>
        {e.nextSession && <p className="text-sm text-brand-700">Buổi tới: {formatDateTime(e.nextSession.startsAt)}</p>}
      </div>
    </Link>
  );
  return (
    <Container className="max-w-4xl py-8">
      <PageHeader title="Lớp học" subtitle="Lịch học, nhật ký từng buổi và trao đổi với gia sư/phụ huynh." />
      {!data?.length ? (
        <Empty title="Chưa có lớp học nào" icon={<GraduationCap className="h-10 w-10" />}>
          {isTutor ? (
            <>Lớp được tạo khi phụ huynh đặt học thử với bạn — hoặc mời ngay học sinh bạn đang dạy để quản lý lịch, nhận xét và học phí tại đây.
              <div className="mt-4"><ButtonLink href="/gia-su-panel/moi-hoc-sinh">Mời học sinh của tôi</ButtonLink></div></>
          ) : (
            <>Lớp được tạo khi bạn đặt lịch học thử với một gia sư.
              <div className="mt-4 flex flex-wrap justify-center gap-2"><ButtonLink href="/gia-su">Tìm gia sư</ButtonLink><ButtonLink href="/phu-huynh/dang-yeu-cau" variant="outline">Nhờ Learnly đề xuất</ButtonLink></div></>
          )}
        </Empty>
      ) : (
        <div className="space-y-6">
          {live.length > 0 && <div className="space-y-3">{live.map(row)}</div>}
          {past.length > 0 && (<><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Đã kết thúc</h2><div className="space-y-3 opacity-80">{past.map(row)}</div></>)}
        </div>
      )}
    </Container>
  );
}

export default function Page() { return <RequireAuth><List /></RequireAuth>; }
