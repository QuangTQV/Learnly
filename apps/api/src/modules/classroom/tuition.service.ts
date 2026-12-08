import { Injectable } from '@nestjs/common';
import { TuitionInvoice } from '@prisma/client';
import {
  bankByBin, bankNameMatches, billableSessions, buildVietQr, createInvoiceSchema, formatPeriod, formatVnd, fromVnLocal, invoiceTransferNote,
  tutorBankSchema, vnDateIso,
} from '@learnly/shared';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { CatalogService } from '../catalog/catalog.module';
import { EngagementsService } from '../engagements/engagements.service';
import { NotificationsService } from '../notifications/notifications.service';
import { adminIds } from '../trust/trust.module';

/** Kết quả đối chiếu người nhận tiền: CCCD đã xác minh chưa, tên tài khoản có trùng tên trên CCCD không. */
export interface PayeeCheck { identityVerified: boolean; nameMatches: boolean }

interface InvoiceItem { sessionId: string; startsAt: string; minutes: number; reason: string; amount: number }

/** Kỳ YYYY-MM → khoảng thời gian [from, to) theo giờ Việt Nam. */
export function periodRange(period: string) {
  const [y, m] = period.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: fromVnLocal(`${period}-01`, 0), to: fromVnLocal(`${next}-01`, 0) };
}

export function currentPeriod(d = new Date()) {
  return vnDateIso(d).slice(0, 7);
}

export function previousPeriod(period: string) {
  const [y, m] = period.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * Học phí theo tháng. Learnly không giữ tiền (tránh phạm vi trung gian thanh toán):
 * hệ thống tổng hợp buổi học → gia sư lập hóa đơn → phụ huynh quét VietQR chuyển thẳng cho gia sư → hai bên xác nhận.
 */
@Injectable()
export class TuitionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: CatalogService,
    private readonly engagements: EngagementsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------- Tài khoản nhận tiền ----------------

  async getBank(tutorId: string) {
    const t = await this.prisma.tutorProfile.findUnique({ where: { userId: tutorId }, select: { bankBin: true, bankAccountNo: true, bankAccountName: true } });
    if (!t) throw forbidden();
    if (!t.bankBin) return null;
    return { ...t, bankName: bankByBin(t.bankBin)?.name ?? null, ...(await this.payeeCheck(tutorId, t.bankAccountName!)) };
  }

  /** Đối chiếu tên chủ tài khoản với họ tên đã xác minh qua CCCD (chặn việc nhận tiền vào tài khoản người khác). */
  async payeeCheck(tutorId: string, accountName: string): Promise<PayeeCheck> {
    const t = await this.prisma.tutorProfile.findUniqueOrThrow({ where: { userId: tutorId }, select: { verifiedBadges: true, user: { select: { fullName: true } } } });
    const identityVerified = t.verifiedBadges.includes('IDENTITY');
    return { identityVerified, nameMatches: identityVerified && bankNameMatches(accountName, t.user.fullName) };
  }

  async setBank(tutorId: string, input: z.infer<typeof tutorBankSchema>) {
    await this.prisma.tutorProfile.update({ where: { userId: tutorId }, data: input });
    return this.getBank(tutorId);
  }

  // ---------------- Tổng hợp buổi tính tiền ----------------

  private async billedSessionIds(engagementId: string) {
    const invoices = await this.prisma.tuitionInvoice.findMany({ where: { engagementId, status: { not: 'VOID' } }, select: { items: true } });
    return new Set(invoices.flatMap((i) => (i.items as unknown as InvoiceItem[]).map((x) => x.sessionId)));
  }

  private async candidates(engagementId: string, tutorId: string, hourlyRate: number, period: string) {
    const { from, to } = periodRange(period);
    const sessions = await this.prisma.lessonSession.findMany({
      // Buổi học thử không tính vào học phí tháng
      where: { engagementId, isTrial: false, startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
    });
    const billed = await this.billedSessionIds(engagementId);
    return billableSessions(sessions, tutorId, hourlyRate).filter((c) => !billed.has(c.sessionId));
  }

  private assertPeriod(period: string) {
    const now = currentPeriod();
    const [y, m] = now.split('-').map(Number);
    const oldest = `${y - 1}-${String(m).padStart(2, '0')}`;
    if (period > now || period < oldest) throw badRequest('Chỉ lập hóa đơn cho tháng này hoặc trong 12 tháng gần nhất');
  }

  /** Bản nháp hóa đơn cho gia sư xem trước. */
  async draft(tutorId: string, engagementId: string, period: string) {
    const { e, role } = await this.engagements.access(tutorId, engagementId);
    if (role !== 'tutor') throw forbidden('Chỉ gia sư lập hóa đơn');
    this.assertPeriod(period);
    const items = await this.candidates(e.id, e.tutorId, e.hourlyRate, period);
    const upcoming = await this.prisma.lessonSession.count({
      where: { engagementId, status: 'SCHEDULED', startsAt: { gte: periodRange(period).from, lt: periodRange(period).to } },
    });
    return { period, hourlyRate: e.hourlyRate, items, scheduledNotYetHeld: upcoming, bank: await this.getBank(tutorId) };
  }

  async create(tutorId: string, engagementId: string, input: z.infer<typeof createInvoiceSchema>) {
    const { e, role } = await this.engagements.access(tutorId, engagementId);
    if (role !== 'tutor') throw forbidden('Chỉ gia sư lập hóa đơn');
    if (!['ACTIVE', 'PAUSED', 'ENDED'].includes(e.status)) throw badRequest('Lớp chưa bắt đầu học chính thức');
    this.assertPeriod(input.period);
    const bank = await this.prisma.tutorProfile.findUniqueOrThrow({ where: { userId: tutorId } });
    if (!bank.bankBin || !bank.bankAccountNo || !bank.bankAccountName) throw badRequest('Hãy cập nhật tài khoản nhận học phí trước khi lập hóa đơn');

    const available = await this.candidates(e.id, e.tutorId, e.hourlyRate, input.period);
    const chosen = [...new Set(input.sessionIds)].map((id) => available.find((c) => c.sessionId === id));
    if (chosen.some((c) => !c)) throw badRequest('Có buổi học không hợp lệ hoặc đã nằm trong hóa đơn khác');
    const items: InvoiceItem[] = chosen.map((c) => ({ sessionId: c!.sessionId, startsAt: c!.startsAt, minutes: c!.minutes, reason: c!.reason, amount: c!.amount }));
    const sessionsAmount = items.reduce((n, i) => n + i.amount, 0);
    const total = sessionsAmount + input.adjustment;
    if (total <= 0) throw badRequest('Tổng tiền phải lớn hơn 0');

    const invoice = await this.prisma.$transaction(async (tx) => {
      // Chặn hai hóa đơn trùng buổi khi gửi đồng thời: khóa theo lớp trong transaction
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'invoice:' + e.id}))`;
      const billed = await tx.tuitionInvoice.findMany({ where: { engagementId: e.id, status: { not: 'VOID' } }, select: { items: true } });
      const billedIds = new Set(billed.flatMap((i) => (i.items as unknown as InvoiceItem[]).map((x) => x.sessionId)));
      if (items.some((i) => billedIds.has(i.sessionId))) throw conflict('Có buổi học vừa được lập hóa đơn, vui lòng tải lại');
      const inv = await tx.tuitionInvoice.create({
        data: {
          engagementId: e.id, tutorId, payerUserId: e.payerUserId, period: input.period, items: items as object[],
          sessionsAmount, adjustment: input.adjustment, adjustmentNote: input.adjustment ? input.adjustmentNote ?? null : null,
          total, note: input.note ?? null, bankBin: bank.bankBin!, bankAccountNo: bank.bankAccountNo!, bankAccountName: bank.bankAccountName!,
          dueAt: new Date(Date.now() + input.dueInDays * 86400_000),
        },
      });
      await this.notifications.notify(tx, await this.engagements.parentIds(e), {
        type: 'tuition.invoice_sent', title: `Học phí ${formatPeriod(input.period)}: ${formatVnd(total)}`,
        body: `${items.length} buổi học. Quét mã VietQR trong trang lớp học để chuyển khoản cho gia sư.`, link: `/lop-hoc/${e.id}#hoc-phi`,
      });
      return inv;
    });
    return this.present(invoice, 'tutor', await this.studentName(e.studentId), await this.payeeCheck(tutorId, invoice.bankAccountName));
  }

  private async studentName(studentId: string) {
    return (await this.prisma.studentProfile.findUniqueOrThrow({ where: { id: studentId }, select: { fullName: true } })).fullName;
  }

  private present(inv: TuitionInvoice, role: 'tutor' | 'parent', studentName: string, payee: PayeeCheck) {
    const note = invoiceTransferNote(inv.number, studentName, inv.period);
    const payable = inv.status === 'SENT' || inv.status === 'PARENT_MARKED_PAID';
    return {
      id: inv.id, number: inv.number, period: inv.period, status: inv.status, items: inv.items as unknown as InvoiceItem[],
      sessionsAmount: inv.sessionsAmount, adjustment: inv.adjustment, adjustmentNote: inv.adjustmentNote, total: inv.total, note: inv.note,
      dueAt: inv.dueAt, createdAt: inv.createdAt, parentMarkedPaidAt: inv.parentMarkedPaidAt, paidAt: inv.paidAt, voidedAt: inv.voidedAt,
      overdue: inv.status === 'SENT' && inv.dueAt < new Date(),
      bank: { bin: inv.bankBin, name: bankByBin(inv.bankBin)?.name ?? inv.bankBin, accountNo: inv.bankAccountNo, accountName: inv.bankAccountName },
      transferNote: note,
      // Mã QR chỉ cần khi còn phải thanh toán
      qr: payable ? buildVietQr({ bin: inv.bankBin, accountNo: inv.bankAccountNo, amount: inv.total, note }) : null,
      payee,
      canMarkPaid: role === 'parent' && inv.status === 'SENT',
      canReport: role === 'parent' && inv.status !== 'VOID',
      canConfirm: role === 'tutor' && payable,
      canVoid: role === 'tutor' && payable,
    };
  }

  async list(userId: string, engagementId: string) {
    const { e, role } = await this.engagements.access(userId, engagementId);
    const invoices = await this.prisma.tuitionInvoice.findMany({
      where: { engagementId, ...(role === 'parent' ? { status: { not: 'VOID' } } : {}) },
      orderBy: { createdAt: 'desc' },
    });
    const name = await this.studentName(e.studentId);
    // Mỗi hóa đơn giữ tài khoản tại thời điểm gửi → đối chiếu theo từng hóa đơn
    const checks = new Map<string, PayeeCheck>();
    for (const n of new Set(invoices.map((i) => i.bankAccountName))) checks.set(n, await this.payeeCheck(e.tutorId, n));
    return invoices.map((i) => this.present(i, role, name, checks.get(i.bankAccountName)!));
  }

  private async invoiceAccess(userId: string, id: string) {
    const inv = await this.prisma.tuitionInvoice.findUnique({ where: { id } });
    if (!inv) throw notFound('Hóa đơn');
    const { e, role } = await this.engagements.access(userId, inv.engagementId);
    return { inv, e, role };
  }

  async markPaid(userId: string, id: string) {
    const { inv, e, role } = await this.invoiceAccess(userId, id);
    if (role !== 'parent') throw forbidden();
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.tuitionInvoice.updateMany({ where: { id, status: 'SENT' }, data: { status: 'PARENT_MARKED_PAID', parentMarkedPaidAt: new Date() } });
      if (!res.count) throw badRequest('Hóa đơn không ở trạng thái chờ thanh toán');
      await this.notifications.notify(tx, e.tutorId, {
        type: 'tuition.parent_marked_paid', title: `Phụ huynh báo đã chuyển ${formatVnd(inv.total)}`,
        body: `Học phí ${formatPeriod(inv.period)}. Kiểm tra tài khoản và bấm xác nhận đã nhận tiền.`, link: `/lop-hoc/${e.id}#hoc-phi`,
      });
    });
    return { ok: true };
  }

  async confirm(userId: string, id: string) {
    const { inv, e, role } = await this.invoiceAccess(userId, id);
    if (role !== 'tutor') throw forbidden();
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.tuitionInvoice.updateMany({ where: { id, status: { in: ['SENT', 'PARENT_MARKED_PAID'] } }, data: { status: 'PAID', paidAt: new Date() } });
      if (!res.count) throw badRequest('Hóa đơn không ở trạng thái chờ thanh toán');
      await this.notifications.notify(tx, await this.engagements.parentIds(e), {
        type: 'tuition.paid', title: 'Gia sư đã xác nhận nhận học phí',
        body: `Học phí ${formatPeriod(inv.period)}: ${formatVnd(inv.total)}. Cảm ơn bạn!`, link: `/lop-hoc/${e.id}#hoc-phi`,
      });
    });
    return { ok: true };
  }

  async void(userId: string, id: string) {
    const { inv, e, role } = await this.invoiceAccess(userId, id);
    if (role !== 'tutor') throw forbidden();
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.tuitionInvoice.updateMany({ where: { id, status: { in: ['SENT', 'PARENT_MARKED_PAID'] } }, data: { status: 'VOID', voidedAt: new Date() } });
      if (!res.count) throw badRequest('Không thể hủy hóa đơn đã thanh toán');
      await this.notifications.notify(tx, await this.engagements.parentIds(e), {
        type: 'tuition.voided', title: `Hóa đơn học phí ${formatPeriod(inv.period)} đã được hủy`,
        body: 'Gia sư sẽ gửi lại hóa đơn đúng nếu cần.', link: `/lop-hoc/${e.id}#hoc-phi`,
      });
    });
    return { ok: true };
  }

  /** Phụ huynh báo hóa đơn sai hoặc nghi lừa đảo → mở khiếu nại thanh toán cho Learnly xử lý. */
  async report(userId: string, id: string, reason: string) {
    const { inv, e, role } = await this.invoiceAccess(userId, id);
    if (role !== 'parent') throw forbidden();
    if (inv.status === 'VOID') throw badRequest('Hóa đơn đã bị hủy');
    const open = await this.prisma.dispute.count({ where: { engagementId: e.id, openedById: userId, status: 'OPEN' } });
    if (open >= 3) throw badRequest('Bạn đang có khiếu nại chờ xử lý cho lớp này. Learnly sẽ phản hồi sớm.');
    const payee = await this.payeeCheck(e.tutorId, inv.bankAccountName);
    await this.prisma.$transaction(async (tx) => {
      await tx.dispute.create({
        data: {
          engagementId: e.id, openedById: userId, type: 'PAYMENT',
          description: `[Hóa đơn HP${inv.number} · ${formatPeriod(inv.period)} · ${formatVnd(inv.total)} · TK ${bankByBin(inv.bankBin)?.name ?? inv.bankBin} ${inv.bankAccountNo} ${inv.bankAccountName}` +
            `${payee.nameMatches ? '' : ' · TÊN TK KHÔNG KHỚP CCCD'}] ${reason}`,
        },
      });
      await this.notifications.notify(tx, await adminIds(tx), {
        type: 'admin.dispute_opened', title: `Khiếu nại hóa đơn HP${inv.number}`, body: reason.slice(0, 140), link: '/admin/khieu-nai',
      });
    });
    return { ok: true };
  }

  // ---------------- Tổng quan cho gia sư ----------------

  /** Những gì gia sư cần làm với học phí: buổi chưa lập hóa đơn, hóa đơn chờ xác nhận, khoản còn phải thu. */
  async tutorOverview(tutorId: string) {
    const names = await this.catalog.lookup();
    const period = currentPeriod();
    const prev = previousPeriod(period);
    const engagements = await this.prisma.engagement.findMany({
      where: { tutorId, status: { in: ['ACTIVE', 'PAUSED', 'ENDED'] }, OR: [{ endedAt: null }, { endedAt: { gt: periodRange(prev).from } }] },
      include: { student: { select: { fullName: true } } },
    });
    const unbilled: { engagementId: string; studentName: string; subjectName: string | undefined; period: string; sessions: number; amount: number }[] = [];
    for (const e of engagements) {
      for (const p of [prev, period]) {
        const c = (await this.candidates(e.id, tutorId, e.hourlyRate, p)).filter((x) => x.suggested);
        if (c.length) unbilled.push({ engagementId: e.id, studentName: e.student.fullName, subjectName: names.subjects.get(e.subjectId), period: p, sessions: c.length, amount: c.reduce((n, x) => n + x.amount, 0) });
      }
    }
    const open = await this.prisma.tuitionInvoice.findMany({
      where: { tutorId, status: { in: ['SENT', 'PARENT_MARKED_PAID'] } },
      orderBy: { dueAt: 'asc' },
      include: { engagement: { include: { student: { select: { fullName: true } } } } },
    });
    const { from } = periodRange(period);
    const received = await this.prisma.tuitionInvoice.aggregate({ where: { tutorId, status: 'PAID', paidAt: { gte: from } }, _sum: { total: true } });
    return {
      bank: await this.getBank(tutorId),
      unbilled,
      open: open.map((i) => ({
        id: i.id, number: i.number, engagementId: i.engagementId, studentName: i.engagement.student.fullName, period: i.period,
        total: i.total, status: i.status, dueAt: i.dueAt, overdue: i.status === 'SENT' && i.dueAt < new Date(),
      })),
      outstanding: open.reduce((n, i) => n + i.total, 0),
      receivedThisMonth: received._sum.total ?? 0,
    };
  }

  // ---------------- Job nhắc nhở (worker) ----------------

  /**
   * 1. Hóa đơn quá hạn chưa thanh toán: nhắc phụ huynh một lần.
   * 2. Ngày 1–5 hằng tháng: nhắc gia sư lập hóa đơn cho tháng trước nếu còn buổi chưa tính (mỗi gia sư một lần/kỳ).
   */
  async runReminders(now = new Date()) {
    const overdue = await this.prisma.tuitionInvoice.findMany({
      where: { status: 'SENT', dueAt: { lt: now }, remindedAt: null },
      include: { engagement: true },
      take: 200,
    });
    for (const inv of overdue) {
      await this.prisma.$transaction(async (tx) => {
        const res = await tx.tuitionInvoice.updateMany({ where: { id: inv.id, remindedAt: null }, data: { remindedAt: now } });
        if (!res.count) return;
        await this.notifications.notify(tx, await this.engagements.parentIds(inv.engagement), {
          type: 'tuition.overdue', title: `Nhắc học phí ${formatPeriod(inv.period)}: ${formatVnd(inv.total)}`,
          body: 'Hóa đơn đã quá hạn. Nếu bạn đã chuyển khoản, hãy bấm "Tôi đã chuyển khoản" để gia sư xác nhận.',
          link: `/lop-hoc/${inv.engagementId}#hoc-phi`,
        });
      });
    }

    const day = Number(vnDateIso(now).slice(8, 10));
    if (day > 5) return { overdue: overdue.length, nudged: 0 };
    const prev = previousPeriod(currentPeriod(now));
    const { from, to } = periodRange(prev);
    const tutorIds = await this.prisma.lessonSession.findMany({
      where: { status: { in: ['COMPLETED', 'NO_SHOW_STUDENT'] }, isTrial: false, startsAt: { gte: from, lt: to }, engagement: { status: { in: ['ACTIVE', 'PAUSED', 'ENDED'] } } },
      distinct: ['tutorId'], select: { tutorId: true },
    });
    const link = `/gia-su-panel/hoc-phi?ky=${prev}`;
    let nudged = 0;
    for (const { tutorId } of tutorIds) {
      if (await this.prisma.notification.count({ where: { userId: tutorId, type: 'tuition.reminder_create', link } })) continue;
      const engagements = await this.prisma.engagement.findMany({ where: { tutorId, status: { in: ['ACTIVE', 'PAUSED', 'ENDED'] } } });
      let classes = 0;
      for (const e of engagements) if ((await this.candidates(e.id, tutorId, e.hourlyRate, prev)).some((c) => c.suggested)) classes++;
      if (!classes) continue;
      await this.prisma.$transaction((tx) => this.notifications.notify(tx, tutorId, {
        type: 'tuition.reminder_create', title: `Lập hóa đơn học phí ${formatPeriod(prev)}`,
        body: `${classes} lớp còn buổi học chưa tính tiền. Learnly đã tổng hợp sẵn — chỉ cần kiểm tra và gửi.`, link,
      }));
      nudged++;
    }
    return { overdue: overdue.length, nudged };
  }
}
