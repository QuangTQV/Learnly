import { Injectable, Logger } from '@nestjs/common';
import { Engagement } from '@prisma/client';
import { calcConnectionFee, CONNECTION_FEE, formatVnd } from '@learnly/shared';
import { AuditService } from '../../common/audit.service';
import { config } from '../../common/config';
import { badRequest, notFound } from '../../common/errors';
import { PrismaService, Tx } from '../../common/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { createPayosLink, verifyPayosWebhook } from './payos';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async createConnectionFee(tx: Tx, engagement: Engagement, sessionsPerWeek: number) {
    const { amount, monthlyTuition } = calcConnectionFee({
      hourlyRate: engagement.hourlyRate, sessionMinutes: engagement.sessionMinutes, sessionsPerWeek,
    });
    const order = await tx.order.create({
      data: {
        payerUserId: engagement.tutorId, type: 'CONNECTION_FEE', engagementId: engagement.id, amount,
        description: `Phí kết nối lớp (${Math.round(CONNECTION_FEE.rate * 100)}% học phí 4 tuần đầu ≈ ${formatVnd(monthlyTuition)})`,
        dueAt: new Date(Date.now() + CONNECTION_FEE.dueHours * 3600_000),
      },
    });
    await this.notifications.notify(tx, engagement.tutorId, {
      type: 'order.created',
      title: 'Chúc mừng! Lớp học đã chính thức bắt đầu',
      body: `Phí kết nối ${formatVnd(amount)}, vui lòng thanh toán trong ${CONNECTION_FEE.dueHours} giờ.`,
      link: '/gia-su-panel/thanh-toan',
    });
    return order;
  }

  listMine(userId: string) {
    return this.prisma.order.findMany({ where: { payerUserId: userId }, orderBy: { createdAt: 'desc' } });
  }

  /** Thông tin thanh toán: link PayOS hoặc chuyển khoản VietQR (đối soát thủ công bởi admin). */
  async checkout(userId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.payerUserId !== userId) throw notFound('Đơn thanh toán');
    if (order.status !== 'PENDING') throw badRequest('Đơn không ở trạng thái chờ thanh toán');
    const transferContent = `LEARNLY ${order.orderCode}`;
    if (config.paymentProvider === 'payos') {
      if (!order.checkoutUrl) {
        const link = await createPayosLink({
          orderCode: order.orderCode, amount: order.amount, description: transferContent,
          returnUrl: `${config.appUrl}/gia-su-panel/thanh-toan?paid=${order.id}`,
          cancelUrl: `${config.appUrl}/gia-su-panel/thanh-toan`,
        });
        await this.prisma.order.update({ where: { id: order.id }, data: { checkoutUrl: link.checkoutUrl, provider: 'payos' } });
        return { provider: 'payos', checkoutUrl: link.checkoutUrl };
      }
      return { provider: 'payos', checkoutUrl: order.checkoutUrl };
    }
    const bin = process.env.BANK_BIN ?? '';
    const acc = process.env.BANK_ACCOUNT_NO ?? '';
    const name = process.env.BANK_ACCOUNT_NAME ?? '';
    return {
      provider: 'manual',
      bank: { bin, accountNo: acc, accountName: name },
      amount: order.amount,
      transferContent,
      // VietQR quick link: mọi app ngân hàng VN quét được
      qrImageUrl: `https://img.vietqr.io/image/${bin}-${acc}-compact2.png?amount=${order.amount}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(name)}`,
    };
  }

  async handlePayosWebhook(body: { data?: Record<string, unknown>; signature?: string }) {
    const key = process.env.PAYOS_CHECKSUM_KEY;
    if (!key || !body.data || !body.signature || !verifyPayosWebhook(body.data, body.signature, key)) {
      throw badRequest('Invalid signature');
    }
    const data = body.data as { orderCode: number; amount: number; reference?: string; code?: string };
    if (data.code !== '00') return { ok: true };
    const order = await this.prisma.order.findUnique({ where: { orderCode: Number(data.orderCode) } });
    if (!order) {
      this.logger.warn(`Webhook cho đơn không tồn tại: ${data.orderCode}`);
      return { ok: true };
    }
    await this.markPaid(order.id, { provider: 'payos', providerTxnId: data.reference ?? String(data.orderCode), amount: Number(data.amount), raw: body.data });
    return { ok: true };
  }

  /** Idempotent: webhook gửi lại hoặc admin bấm 2 lần đều an toàn. */
  async markPaid(orderId: string, txn: { provider: string; providerTxnId: string; amount: number; raw: object }, actorId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      const existing = await tx.paymentTransaction.findUnique({
        where: { provider_providerTxnId: { provider: txn.provider, providerTxnId: txn.providerTxnId } },
      });
      if (existing) return;
      await tx.paymentTransaction.create({
        data: { orderId, provider: txn.provider, providerTxnId: txn.providerTxnId, amount: txn.amount, rawPayload: txn.raw },
      });
      if (order.status !== 'PENDING') return;
      if (txn.amount < order.amount) {
        this.logger.warn(`Đơn ${order.orderCode} thanh toán thiếu: ${txn.amount}/${order.amount}`);
        return;
      }
      await tx.order.update({ where: { id: orderId }, data: { status: 'PAID', paidAt: new Date(), provider: txn.provider } });
      await this.notifications.notify(tx, order.payerUserId, {
        type: 'order.paid', title: 'Đã nhận thanh toán', body: `Learnly đã nhận ${formatVnd(order.amount)}. Cảm ơn bạn!`,
        link: '/gia-su-panel/thanh-toan',
      });
      if (actorId) {
        await this.audit.log({ actorId, action: 'order.mark_paid', entityType: 'order', entityId: orderId, data: { providerTxnId: txn.providerTxnId } }, tx);
      }
    });
  }

  async refund(orderId: string, reason: string, actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.status !== 'PAID') throw badRequest('Chỉ hoàn tiền đơn đã thanh toán');
      await tx.order.update({ where: { id: orderId }, data: { status: 'REFUNDED', refundedAt: new Date(), refundReason: reason } });
      await this.audit.log({ actorId, action: 'order.refund', entityType: 'order', entityId: orderId, data: { reason } }, tx);
      await this.notifications.notify(tx, order.payerUserId, {
        type: 'order.refunded', title: 'Phí kết nối được hoàn lại',
        body: `${formatVnd(order.amount)} sẽ được chuyển lại cho bạn trong 3–5 ngày làm việc. Lý do: ${reason}`,
        link: '/gia-su-panel/thanh-toan',
      });
    });
  }

  async cancelOrderForEngagement(tx: Tx, engagementId: string) {
    await tx.order.updateMany({ where: { engagementId, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  }

  /** Gia sư nợ phí quá hạn thì tạm dừng nhận lớp mới (lớp đang dạy không bị ảnh hưởng). */
  async hasOverdue(userId: string) {
    return (await this.prisma.order.count({ where: { payerUserId: userId, status: 'PENDING', dueAt: { lt: new Date() } } })) > 0;
  }
}
