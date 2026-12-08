import { Body, Controller, Injectable, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { reviewReplySchema, reviewSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../../common/auth';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { ZodPipe } from '../../common/zod';
import { NotificationsService } from '../notifications/notifications.service';
import { recomputeTutorStats } from '../tutors/tutor-stats';

const EDIT_WINDOW_DAYS = 30;
/** Đánh giá thấp được admin xem trước khi hiển thị để chống đánh giá ác ý (SLA 48h). */
const MODERATE_AT_OR_BELOW = 2;

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationsService) {}

  async upsert(userId: string, engagementId: string, input: z.infer<typeof reviewSchema>) {
    const e = await this.prisma.engagement.findUnique({
      where: { id: engagementId },
      include: { student: { include: { guardians: true } }, sessions: { where: { status: 'COMPLETED' }, take: 1 } },
    });
    const isParent = e && (e.payerUserId === userId || e.student.guardians.some((g) => g.guardianUserId === userId));
    if (!e || !isParent) throw notFound('Lớp học');
    // Lớp gia sư tự mời không được đánh giá công khai: tránh tự mời người quen để nâng điểm
    if (e.origin === 'TUTOR_OWN') throw badRequest('Đánh giá công khai chỉ dành cho lớp kết nối qua Learnly');
    // Chỉ người đã học thật mới được đánh giá
    if (!e.sessions.length) throw badRequest('Bạn có thể đánh giá sau khi có ít nhất một buổi học hoàn thành');
    const existing = await this.prisma.review.findUnique({ where: { engagementId_authorId: { engagementId, authorId: userId } } });
    if (existing && Date.now() - existing.createdAt.getTime() > EDIT_WINDOW_DAYS * 86400_000) {
      throw badRequest(`Chỉ sửa đánh giá trong ${EDIT_WINDOW_DAYS} ngày`);
    }
    const status = input.rating <= MODERATE_AT_OR_BELOW ? 'PENDING_MODERATION' : 'PUBLISHED';
    await this.prisma.$transaction(async (tx) => {
      await tx.review.upsert({
        where: { engagementId_authorId: { engagementId, authorId: userId } },
        update: { rating: input.rating, criteria: input.criteria, comment: input.comment, status },
        create: { engagementId, tutorId: e.tutorId, authorId: userId, rating: input.rating, criteria: input.criteria, comment: input.comment, status },
      });
      await recomputeTutorStats(tx, e.tutorId);
      if (status === 'PUBLISHED') {
        await this.notifications.notify(tx, e.tutorId, {
          type: 'review.received', title: `Bạn nhận được đánh giá ${input.rating}★`, body: input.comment.slice(0, 140), link: `/lop-hoc/${engagementId}`,
        });
      }
    });
    return { ok: true, status };
  }

  async reply(userId: string, reviewId: string, reply: string) {
    const r = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!r) throw notFound('Đánh giá');
    if (r.tutorId !== userId) throw forbidden();
    if (r.tutorReply) throw badRequest('Bạn đã phản hồi đánh giá này');
    await this.prisma.review.update({ where: { id: reviewId }, data: { tutorReply: reply, tutorRepliedAt: new Date() } });
    return { ok: true };
  }
}

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Post('engagements/:id/review')
  upsert(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>) {
    return this.reviews.upsert(user.id, id, body);
  }

  @Post('reviews/:id/reply')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reviewReplySchema)) body: z.infer<typeof reviewReplySchema>) {
    return this.reviews.reply(user.id, id, body.reply);
  }
}

@Module({ controllers: [ReviewsController], providers: [ReviewsService] })
export class ReviewsModule {}
