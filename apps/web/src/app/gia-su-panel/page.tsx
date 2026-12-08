'use client';
import { CheckCircle2, Circle, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { LABELS } from '@learnly/shared';
import { TutorNav } from '@/components/pages/tutor-nav';
import { useAuth } from '@/components/providers';
import { RequireAuth } from '@/components/require-auth';
import { Alert, Badge, ButtonLink, Container, PageHeader, Spinner, Stars } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { formatVnd } from '@/lib/format';
import type { Order } from '@/lib/types';

interface TutorMe { status: string; slug: string; reviewNote: string | null; ratingAvg: number; ratingCount: number; completedSessions: number; activeEngagements: number; lateCancelCount: number; checklist: { key: string; label: string; done: boolean }[] }

function Dashboard() {
  const { me } = useAuth();
  const t = useApi<TutorMe>('/tutor/me');
  const apps = useApi<{ status: string; tutorConfirmed: boolean }[]>('/tutor/applications');
  const orders = useApi<Order[]>('/orders/mine');
  if (t.loading || !t.data) return <Spinner />;
  const p = t.data;
  const invites = apps.data?.filter((a) => a.status === 'PENDING' && !a.tutorConfirmed).length ?? 0;
  const due = orders.data?.filter((o) => o.status === 'PENDING') ?? [];
  const done = p.checklist.filter((c) => c.done).length;
  const statusColor = { DRAFT: 'slate', PENDING_REVIEW: 'amber', APPROVED: 'green', REJECTED: 'red', SUSPENDED: 'red' } as const;

  return (
    <Container className="py-8">
      <PageHeader title={`Chào ${me!.fullName.split(' ').pop()}!`} subtitle={<>Trạng thái hồ sơ: <Badge color={statusColor[p.status as keyof typeof statusColor]}>{LABELS.tutorStatus[p.status as keyof typeof LABELS.tutorStatus]}</Badge></>}
        actions={p.status === 'APPROVED' ? <ButtonLink href={`/gia-su/${p.slug}`} variant="outline"><ExternalLink className="h-4 w-4" /> Xem hồ sơ công khai</ButtonLink> : null} />
      <TutorNav />

      <div className="space-y-4">
        {p.status === 'REJECTED' && p.reviewNote && <Alert kind="warning"><b>Learnly cần bạn bổ sung:</b> {p.reviewNote}</Alert>}
        {p.status === 'SUSPENDED' && <Alert>Hồ sơ đang tạm ẩn{p.reviewNote ? `: ${p.reviewNote}` : ''}. Liên hệ Learnly để được hỗ trợ.</Alert>}
        {p.status === 'PENDING_REVIEW' && <Alert kind="info">Hồ sơ đang được duyệt (thường trong 24 giờ). Bạn sẽ nhận thông báo ngay khi có kết quả.</Alert>}
        {invites > 0 && <Alert kind="success">Bạn có <b>{invites} lời mời dạy</b> đang chờ phản hồi. <Link className="link" href="/gia-su-panel/ung-tuyen">Phản hồi ngay</Link> — phản hồi nhanh giúp bạn được ưu tiên đề xuất.</Alert>}
        {due.length > 0 && <Alert kind="warning">Bạn có {due.length} khoản phí kết nối chờ thanh toán ({formatVnd(due.reduce((s, o) => s + o.amount, 0))}). <Link className="link" href="/gia-su-panel/thanh-toan">Thanh toán</Link></Alert>}
      </div>

      <div className="card mt-6 flex flex-col gap-4 border-brand-200 bg-gradient-to-r from-brand-50 to-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-brand-900">Quản lý cả học sinh bạn đang dạy — miễn phí</p>
          <p className="mt-1 text-sm text-slate-600">Gửi link mời phụ huynh qua Zalo: lịch học, nhắc lịch, nhận xét buổi học và học phí VietQR cuối tháng ở một nơi. Không thu phí kết nối.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <ButtonLink href="/gia-su-panel/moi-hoc-sinh">Mời học sinh</ButtonLink>
          <ButtonLink href="/gia-su-panel/hoc-phi" variant="outline">Học phí</ButtonLink>
          <ButtonLink href="/lich" variant="outline">Lịch dạy</ButtonLink>
        </div>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        {p.status === 'APPROVED' ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-5"><p className="text-sm text-slate-500">Đánh giá</p><div className="mt-1">{p.ratingCount ? <Stars value={p.ratingAvg} count={p.ratingCount} size={18} /> : <span className="text-slate-400">Chưa có</span>}</div></div>
            <div className="card p-5"><p className="text-sm text-slate-500">Lớp đang dạy</p><p className="mt-1 text-2xl font-bold">{p.activeEngagements}</p></div>
            <div className="card p-5"><p className="text-sm text-slate-500">Buổi đã dạy</p><p className="mt-1 text-2xl font-bold">{p.completedSessions}</p></div>
            <div className="card p-5 sm:col-span-3">
              <p className="font-semibold">Mẹo để nhận nhiều lớp hơn</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                <li>• Phản hồi lời mời trong vài giờ — tỷ lệ phản hồi ảnh hưởng thứ hạng đề xuất.</li>
                <li>• Mở thêm khung giờ rảnh và khu vực dạy để khớp với nhiều yêu cầu hơn.</li>
                <li>• Ghi nhận buổi học chi tiết — phụ huynh hài lòng sẽ để lại đánh giá tốt.</li>
                <li>• Tránh hủy buổi trong vòng 12 giờ (đã hủy muộn: {p.lateCancelCount} lần).</li>
              </ul>
            </div>
          </div>
        ) : (
          <div className="card p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Hoàn thiện hồ sơ để bắt đầu nhận lớp</h2>
              <span className="text-sm text-slate-500">{done}/{p.checklist.length}</span>
            </div>
            <div className="mt-2 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${(done / p.checklist.length) * 100}%` }} /></div>
            <ul className="mt-4 space-y-2">
              {p.checklist.map((c) => (
                <li key={c.key} className="flex items-center gap-2 text-[15px]">
                  {c.done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-slate-300" />}
                  <span className={c.done ? 'text-slate-500 line-through' : ''}>{c.label}</span>
                  {!c.done && c.key === 'phone' && <Link href="/xac-minh?next=/gia-su-panel" className="link text-sm">Xác minh</Link>}
                </li>
              ))}
            </ul>
            <ButtonLink href="/gia-su-panel/ho-so" className="mt-5">Cập nhật hồ sơ</ButtonLink>
          </div>
        )}
        <div className="card p-5 text-sm text-slate-600">
          <p className="font-semibold text-slate-800">Learnly hoạt động thế nào với gia sư?</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4">
            <li>Hồ sơ được duyệt → hiển thị với phụ huynh phù hợp.</li>
            <li>Ứng tuyển lớp trong “Lớp phù hợp”, hoặc nhận lời mời từ phụ huynh.</li>
            <li>Phụ huynh chọn bạn và đặt giờ học thử trong lịch rảnh của bạn.</li>
            <li>Sau buổi thử, phụ huynh đồng ý học tiếp → bạn thanh toán phí kết nối một lần.</li>
          </ol>
        </div>
      </div>
    </Container>
  );
}

export default function Page() { return <RequireAuth role="TUTOR"><Dashboard /></RequireAuth>; }
