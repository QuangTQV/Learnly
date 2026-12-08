import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { config } from '../../common/config';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';

const givenName = (full: string) => full.trim().split(/\s+/).pop() ?? full;

/** Ký tự đặc biệt trong giá trị iCalendar (RFC 5545 §3.3.11). */
function icsText(v: string) {
  return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Gấp dòng dài hơn 75 octet (RFC 5545 §3.1), không cắt giữa ký tự UTF-8. */
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Lịch học/dạy tổng hợp mọi lớp + link lịch (iCal) để đồng bộ Google Calendar, lịch iPhone. */
@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService, private readonly catalog: CatalogService) {}

  private async engagementIds(userId: string) {
    const guardianOf = await this.prisma.studentGuardian.findMany({ where: { guardianUserId: userId }, select: { studentId: true } });
    const es = await this.prisma.engagement.findMany({
      where: { OR: [{ tutorId: userId }, { payerUserId: userId }, { studentId: { in: guardianOf.map((g) => g.studentId) } }] },
      select: { id: true },
    });
    return es.map((e) => e.id);
  }

  private async sessionsFor(userId: string, from: Date, to: Date) {
    const ids = await this.engagementIds(userId);
    const sessions = await this.prisma.lessonSession.findMany({
      where: { engagementId: { in: ids }, startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
      include: {
        engagement: {
          select: {
            id: true, tutorId: true, subjectId: true, gradeLevelId: true, mode: true, status: true, locationNote: true,
            student: { select: { fullName: true } }, tutor: { select: { user: { select: { fullName: true } } } },
          },
        },
      },
    });
    const names = await this.catalog.lookup();
    return sessions.map((s) => ({
      id: s.id, engagementId: s.engagementId, startsAt: s.startsAt, endsAt: s.endsAt, status: s.status, isTrial: s.isTrial,
      role: s.engagement.tutorId === userId ? 'tutor' as const : 'parent' as const,
      subjectName: names.subjects.get(s.engagement.subjectId) ?? '', gradeName: names.grades.get(s.engagement.gradeLevelId) ?? '',
      studentName: s.engagement.student.fullName, tutorName: s.engagement.tutor.user.fullName, mode: s.engagement.mode,
      locationNote: s.engagement.locationNote,
    }));
  }

  async range(userId: string, fromIso: string, toIso: string) {
    const from = new Date(fromIso);
    const to = new Date(toIso);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw badRequest('Khoảng thời gian không hợp lệ');
    if (to.getTime() - from.getTime() > 62 * 86400_000) throw badRequest('Tối đa 62 ngày mỗi lần xem');
    return this.sessionsFor(userId, from, to);
  }

  private feedUrl(token: string) {
    return `${config.appUrl}/api/calendar/${token}/learnly.ics`;
  }

  async feedInfo(userId: string) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { calendarToken: true } });
    return { url: u.calendarToken ? this.feedUrl(u.calendarToken) : null };
  }

  /** Tạo mới (hoặc đổi) link lịch. Link cũ hết hiệu lực ngay. */
  async rotate(userId: string) {
    const token = randomBytes(24).toString('base64url');
    await this.prisma.user.update({ where: { id: userId }, data: { calendarToken: token } });
    return { url: this.feedUrl(token) };
  }

  async disable(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { calendarToken: null } });
    return { ok: true };
  }

  /** Nội dung iCalendar: 30 ngày trước → 90 ngày tới. */
  async ics(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound('Lịch');
    const user = await this.prisma.user.findUnique({ where: { calendarToken: token }, select: { id: true, status: true } });
    if (!user || user.status !== 'ACTIVE') throw notFound('Lịch');
    const now = Date.now();
    const sessions = await this.sessionsFor(user.id, new Date(now - 30 * 86400_000), new Date(now + 90 * 86400_000));
    const stamp = icsDate(new Date());
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Learnly//Lich hoc//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'X-WR-CALNAME:Learnly', 'X-WR-TIMEZONE:Asia/Ho_Chi_Minh', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ];
    for (const s of sessions) {
      if (!['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(s.status)) continue;
      const what = `${s.subjectName} ${s.gradeName}`.trim();
      const summary = s.role === 'tutor'
        ? `${s.isTrial ? 'Dạy thử' : 'Dạy'} ${what} – ${givenName(s.studentName)}`
        : `${givenName(s.studentName)} ${s.isTrial ? 'học thử' : 'học'} ${what} – ${s.tutorName}`;
      lines.push(
        'BEGIN:VEVENT', `UID:${s.id}@learnly`, `DTSTAMP:${stamp}`, `DTSTART:${icsDate(s.startsAt)}`, `DTEND:${icsDate(s.endsAt)}`,
        `SUMMARY:${icsText(summary)}`,
        `DESCRIPTION:${icsText(`Xem lớp học: ${config.appUrl}/lop-hoc/${s.engagementId}`)}`,
        `URL:${config.appUrl}/lop-hoc/${s.engagementId}`,
        ...(s.mode === 'ONLINE' ? ['LOCATION:Học online'] : s.locationNote ? [`LOCATION:${icsText(s.locationNote)}`] : []),
        `STATUS:${s.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED'}`,
        ...(s.status === 'SCHEDULED' ? ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Sắp đến giờ học', 'TRIGGER:-PT30M', 'END:VALARM'] : []),
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }
}
