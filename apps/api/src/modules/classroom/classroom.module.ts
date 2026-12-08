import { Body, Controller, Get, Header, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  acceptInviteSchema, classInviteSchema, reasonSchema, ClassInviteInput, createInvoiceSchema, homeworkReviewSchema, homeworkSubmitSchema, tutorBankSchema,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public, Roles } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { EngagementsModule } from '../engagements/engagements.module';
import { MessagingModule } from '../messaging/messaging.module';
import { CalendarService } from './calendar.service';
import { HomeworkService } from './homework.service';
import { InvitesService } from './invites.service';
import { currentPeriod, TuitionService } from './tuition.service';

@Controller()
export class ClassroomController {
  constructor(
    private readonly invites: InvitesService,
    private readonly tuition: TuitionService,
    private readonly homework: HomeworkService,
    private readonly calendar: CalendarService,
  ) {}

  // ---------- Mời học sinh sẵn có ----------
  @Roles('TUTOR') @Post('tutor/me/invites')
  createInvite(@CurrentUser() user: AuthUser, @Body(new ZodPipe(classInviteSchema)) body: ClassInviteInput) { return this.invites.create(user, body); }

  @Roles('TUTOR') @Get('tutor/me/invites')
  myInvites(@CurrentUser() user: AuthUser) { return this.invites.listMine(user.id); }

  @Roles('TUTOR') @Post('tutor/me/invites/:id/revoke')
  revokeInvite(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.invites.revoke(user.id, id); }

  @Public() @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Get('invites/:code')
  previewInvite(@Param('code') code: string) { return this.invites.preview(code); }

  @Post('invites/:code/accept')
  acceptInvite(@CurrentUser() user: AuthUser, @Param('code') code: string, @Body(new ZodPipe(acceptInviteSchema)) body: z.infer<typeof acceptInviteSchema>) {
    return this.invites.accept(user, code, body);
  }

  // ---------- Học phí ----------
  @Roles('TUTOR') @Get('tutor/me/bank')
  getBank(@CurrentUser() user: AuthUser) { return this.tuition.getBank(user.id); }

  @Roles('TUTOR') @Put('tutor/me/bank')
  setBank(@CurrentUser() user: AuthUser, @Body(new ZodPipe(tutorBankSchema)) body: z.infer<typeof tutorBankSchema>) { return this.tuition.setBank(user.id, body); }

  @Roles('TUTOR') @Get('tutor/me/tuition')
  tuitionOverview(@CurrentUser() user: AuthUser) { return this.tuition.tutorOverview(user.id); }

  @Get('engagements/:id/invoices/draft')
  invoiceDraft(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('period') period?: string) {
    const p = period ?? currentPeriod();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) throw badRequest('Kỳ không hợp lệ');
    return this.tuition.draft(user.id, id, p);
  }

  @Get('engagements/:id/invoices')
  invoices(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.tuition.list(user.id, id); }

  @Post('engagements/:id/invoices')
  createInvoice(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(createInvoiceSchema)) body: z.infer<typeof createInvoiceSchema>) {
    return this.tuition.create(user.id, id, body);
  }

  @Post('invoices/:id/mark-paid')
  markPaid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.tuition.markPaid(user.id, id); }

  @Post('invoices/:id/confirm')
  confirmInvoice(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.tuition.confirm(user.id, id); }

  @Throttle({ default: { limit: 10, ttl: 3600_000 } }) @Post('invoices/:id/report')
  reportInvoice(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) body: { reason: string }) {
    return this.tuition.report(user.id, id, body.reason);
  }

  @Post('invoices/:id/void')
  voidInvoice(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.tuition.void(user.id, id); }

  // ---------- Bài tập về nhà ----------
  @Get('engagements/:id/homework')
  homeworkList(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.homework.list(user.id, id); }

  @Get('engagements/:id/homework/assignable')
  homeworkAssignable(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.homework.assignable(user.id, id); }

  @Post('engagements/:id/homework')
  submitHomework(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(homeworkSubmitSchema)) body: z.infer<typeof homeworkSubmitSchema>) {
    return this.homework.submit(user.id, id, body);
  }

  @Post('homework/:id/review')
  reviewHomework(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(homeworkReviewSchema)) body: z.infer<typeof homeworkReviewSchema>) {
    return this.homework.review(user.id, id, body);
  }

  // ---------- Lịch ----------
  @Get('calendar/sessions')
  calendarRange(@CurrentUser() user: AuthUser, @Query('from') from: string, @Query('to') to: string) { return this.calendar.range(user.id, from, to); }

  @Get('calendar/feed')
  feed(@CurrentUser() user: AuthUser) { return this.calendar.feedInfo(user.id); }

  @Post('calendar/feed/rotate')
  rotateFeed(@CurrentUser() user: AuthUser) { return this.calendar.rotate(user.id); }

  @Post('calendar/feed/disable')
  disableFeed(@CurrentUser() user: AuthUser) { return this.calendar.disable(user.id); }

  /** Link lịch cho Google Calendar / lịch iPhone. Bảo vệ bằng mã bí mật trong đường dẫn (ứng dụng lịch không gửi cookie). */
  @Public() @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Get('calendar/:token/learnly.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8') @Header('Cache-Control', 'private, max-age=900')
  ics(@Param('token') token: string) { return this.calendar.ics(token); }
}

@Module({
  imports: [CatalogModule, EngagementsModule, MessagingModule],
  controllers: [ClassroomController],
  providers: [InvitesService, TuitionService, HomeworkService, CalendarService],
  exports: [TuitionService],
})
export class ClassroomModule {}
