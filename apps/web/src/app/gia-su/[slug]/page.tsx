import { CalendarCheck, Clock, MapPin, Monitor, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LABELS, WeeklySlot } from '@learnly/shared';
import { SlotList, VerifiedBadges } from '@/components/domain';
import { Avatar, Badge, ButtonLink, Container, Stars } from '@/components/ui';
import { serverApi } from '@/lib/api';
import { SITE_URL } from '@/lib/seo';
import { formatDate, formatVnd } from '@/lib/format';
import type { TutorCardData } from '@/lib/types';

interface Profile extends TutorCardData {
  bio: string;
  memberSince: string;
  responseRate: number | null;
  paidFamilies: number;
  payeeVerified: boolean;
  subjectsDetail: { subjectId: string; subjectName: string; grades: { id: string; name: string }[] }[];
  goals: { id: string; name: string }[];
  availability: WeeklySlot[];
  areas: string[];
  credentials: { type: string; title: string; issuer: string | null; issuedYear: number | null; score: string | null }[];
  reviews: { id: string; rating: number; comment: string; tutorReply: string | null; createdAt: string; authorName: string; subjectName: string; gradeName: string }[];
}

const load = (slug: string) => serverApi<Profile>(`/tutors/by-slug/${encodeURIComponent(slug)}`, 60);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const t = await load((await params).slug);
  if (!t) return { title: 'Không tìm thấy gia sư' };
  const title = `${t.fullName} — Gia sư ${t.subjects.join(', ')}`;
  const url = `${SITE_URL}/gia-su/${t.slug}`;
  return { title, description: t.headline, alternates: { canonical: url }, openGraph: { title, description: t.headline, url, type: 'profile' } };
}

export default async function TutorProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const t = await load((await params).slug);
  if (!t) notFound();
  const bookHref = `/phu-huynh/dang-yeu-cau?tutor=${t.id}&tutorName=${encodeURIComponent(t.fullName)}&subjectId=${t.subjectsDetail[0]?.subjectId ?? ''}`;
  return (
    <Container className="py-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <div className="card p-6">
            <div className="flex flex-col gap-5 sm:flex-row">
              <Avatar url={t.avatarUrl} name={t.fullName} size={112} />
              <div className="flex-1">
                <h1 className="text-2xl font-bold text-slate-900">{t.fullName}</h1>
                <p className="mt-1 text-lg text-slate-700">{t.headline}</p>
                <p className="mt-1 text-slate-500">{LABELS.tutorType[t.tutorType as keyof typeof LABELS.tutorType]} · {t.educationSummary}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                  {t.ratingCount > 0 ? <Stars value={t.ratingAvg} count={t.ratingCount} size={16} /> : <Badge color="brand">Gia sư mới</Badge>}
                  {t.yearsExperience > 0 && <span>{t.yearsExperience} năm kinh nghiệm</span>}
                  {t.completedSessions > 0 && <span>{t.completedSessions} buổi đã dạy trên Learnly</span>}
                  {t.paidFamilies > 0 && <span>{t.paidFamilies} gia đình đã thanh toán học phí qua Learnly</span>}
                  {t.responseRate !== null && <span>Phản hồi {Math.round(t.responseRate * 100)}%</span>}
                </div>
                <div className="mt-3"><VerifiedBadges badges={t.verifiedBadges} /></div>
                {t.payeeVerified && <p className="mt-2 text-sm text-emerald-700">✓ Tài khoản nhận học phí trùng tên trên CCCD đã xác minh</p>}
              </div>
            </div>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold">Giới thiệu</h2>
            <p className="mt-3 whitespace-pre-line leading-relaxed text-slate-700">{t.bio}</p>
            {t.goals.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">{t.goals.map((g) => <Badge key={g.id} color="violet">{g.name}</Badge>)}</div>
            )}
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold">Môn & cấp lớp</h2>
            <div className="mt-3 space-y-2">
              {t.subjectsDetail.map((s) => (
                <div key={s.subjectId} className="flex flex-wrap items-center gap-2">
                  <span className="w-40 font-medium">{s.subjectName}</span>
                  {s.grades.map((g) => <Badge key={g.id}>{g.name}</Badge>)}
                </div>
              ))}
            </div>
          </div>

          {t.credentials.length > 0 && (
            <div className="card p-6">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-emerald-600" /> Bằng cấp đã được Learnly xác minh</h2>
              <ul className="mt-3 space-y-2">
                {t.credentials.map((c, i) => (
                  <li key={i} className="text-slate-700">
                    <b>{c.title}</b>{c.score ? ` — ${c.score}` : ''}<span className="text-slate-500">{[c.issuer, c.issuedYear].filter(Boolean).length ? ` · ${[c.issuer, c.issuedYear].filter(Boolean).join(', ')}` : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="card p-6">
            <h2 className="text-lg font-semibold">Đánh giá từ phụ huynh ({t.ratingCount})</h2>
            {t.reviews.length === 0 ? (
              <p className="mt-3 text-slate-500">Chưa có đánh giá. Đánh giá trên Learnly chỉ đến từ phụ huynh đã thực sự học với gia sư.</p>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {t.reviews.map((r) => (
                  <div key={r.id} className="py-4 first:pt-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <Stars value={r.rating} />
                      <span className="font-medium">{r.authorName}</span>
                      <span className="text-slate-400">· {r.subjectName} {r.gradeName} · {formatDate(r.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-slate-700">{r.comment}</p>
                    {r.tutorReply && <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600"><b>Gia sư phản hồi:</b> {r.tutorReply}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <div className="card p-6">
            <div><span className="text-3xl font-bold">{formatVnd(t.hourlyRate)}</span><span className="text-slate-500">/giờ</span></div>
            <div className="mt-3 space-y-1.5 text-sm text-slate-600">
              {t.teachesOnline && <p className="flex items-center gap-2"><Monitor className="h-4 w-4" /> Dạy online</p>}
              {t.teachesOffline && <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /> Tại nhà: {t.areas.length ? t.areas.slice(0, 6).join(', ') + (t.areas.length > 6 ? ` và ${t.areas.length - 6} nơi khác` : '') : t.provinceName}</p>}
            </div>
            <ButtonLink href={bookHref} className="mt-5 w-full" size="lg"><CalendarCheck className="h-5 w-5" /> Đặt học thử</ButtonLink>
            <p className="mt-2 text-center text-xs text-slate-500">Gia sư xác nhận trong 48 giờ. Thông tin liên hệ hiển thị sau khi đặt lịch học thử.</p>
          </div>
          <div className="card p-6">
            <h3 className="flex items-center gap-2 font-semibold"><Clock className="h-4 w-4" /> Lịch rảnh trong tuần</h3>
            <div className="mt-3"><SlotList slots={t.availability} /></div>
          </div>
        </aside>
      </div>
      {/* Điện thoại: nút đặt học thử luôn trong tầm tay, không phải cuộn xuống cuối trang. */}
      <div className="fixed inset-x-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden" style={{ bottom: 'var(--bnav, 0px)' }}>
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="leading-tight"><span className="text-lg font-bold">{formatVnd(t.hourlyRate)}</span><span className="text-sm text-slate-500">/giờ</span></p>
            <p className="truncate text-xs text-slate-500">Học thử trước · gia sư xác nhận trong 48 giờ</p>
          </div>
          <ButtonLink href={bookHref}><CalendarCheck className="h-4 w-4" /> Đặt học thử</ButtonLink>
        </div>
      </div>
      <div className="h-20 lg:hidden" aria-hidden />
    </Container>
  );
}
