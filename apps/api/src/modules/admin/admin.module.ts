import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { TutorStatus } from '@prisma/client';
import { adminProposeSchema, reasonSchema, resolveCaseSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { MatchingModule } from '../matching/matching.module';
import { MatchingService } from '../matching/matching.service';
import { RequestsModule } from '../requests/requests.module';
import { RequestsService } from '../requests/requests.service';
import { TutorsModule } from '../tutors/tutors.module';
import { AdminService } from './admin.service';

const credentialVerdict = z.object({ verdict: z.enum(['VERIFIED', 'REJECTED']), reason: z.string().trim().max(500).optional() });
const optionalReason = z.object({ reason: z.string().trim().max(500).optional() });
const reference = z.object({ reference: z.string().trim().max(100).default('') });
const moderation = z.object({ publish: z.boolean() });

@Roles('ADMIN')
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService, private readonly requests: RequestsService, private readonly matching: MatchingService) {}

  @Get('overview') overview() { return this.admin.overview(); }

  @Get('matching/metrics')
  matchingMetrics(@Query('days') days?: string) { return this.matching.metrics(Math.min(Math.max(Number(days) || 90, 7), 365)); }

  @Get('tutors')
  tutors(@Query('status') status?: TutorStatus, @Query('q') q?: string) { return this.admin.listTutors(status || undefined, q || undefined); }

  @Get('tutors/:id') tutor(@Param('id', ParseUUIDPipe) id: string) { return this.admin.tutorDetail(id); }

  @Post('tutors/:id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.admin.approveTutor(u.id, id); }

  @Post('tutors/:id/reject')
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) b: z.infer<typeof reasonSchema>) {
    return this.admin.rejectTutor(u.id, id, b.reason);
  }

  @Post('tutors/:id/suspend')
  suspend(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) b: z.infer<typeof reasonSchema>) {
    return this.admin.suspendTutor(u.id, id, b.reason);
  }

  @Post('credentials/:id/review')
  credential(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(credentialVerdict)) b: z.infer<typeof credentialVerdict>) {
    return this.admin.reviewCredential(u.id, id, b.verdict, b.reason);
  }

  @Get('requests')
  listRequests(@Query('filter') filter: 'help' | 'open' | 'all' = 'help') { return this.admin.listRequests(filter); }

  @Get('requests/:id') request(@Param('id', ParseUUIDPipe) id: string) { return this.admin.requestDetail(id); }

  @Post('requests/:id/propose')
  propose(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(adminProposeSchema)) b: z.infer<typeof adminProposeSchema>) {
    return this.requests.adminPropose(u.id, id, b.tutorId, b.message);
  }

  @Get('cases') cases() { return this.admin.listCases(); }

  @Post('disputes/:id/resolve')
  resolveDispute(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resolveCaseSchema)) b: z.infer<typeof resolveCaseSchema>) {
    return this.admin.resolveDispute(u.id, id, b.status, b.resolution);
  }

  @Post('reports/:id/resolve')
  resolveReport(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(resolveCaseSchema)) b: z.infer<typeof resolveCaseSchema>) {
    return this.admin.resolveReport(u.id, id, b.status, b.resolution);
  }

  @Post('reviews/:id/moderate')
  moderate(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moderation)) b: z.infer<typeof moderation>) {
    return this.admin.moderateReview(u.id, id, b.publish);
  }

  @Get('orders') orders(@Query('status') status?: string) { return this.admin.listOrders(status || undefined); }

  @Post('orders/:id/mark-paid')
  markPaid(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reference)) b: z.infer<typeof reference>) {
    return this.admin.markOrderPaid(u.id, id, b.reference);
  }

  @Post('orders/:id/refund')
  refund(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) b: z.infer<typeof reasonSchema>) {
    return this.admin.refundOrder(u.id, id, b.reason);
  }

  @Get('users') users(@Query('q') q?: string) { return this.admin.listUsers(q || undefined); }

  @Post('users/:id/lock')
  lock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reasonSchema)) b: z.infer<typeof reasonSchema>) {
    return this.admin.setUserLock(u.id, id, true, b.reason);
  }

  @Post('users/:id/unlock')
  unlock(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(optionalReason)) _b: z.infer<typeof optionalReason>) {
    return this.admin.setUserLock(u.id, id, false);
  }

  @Get('audit/:type/:id')
  audit(@Param('type') type: string, @Param('id') id: string) { return this.admin.auditTrail(type, id); }
}


@Module({ imports: [CatalogModule, MatchingModule, RequestsModule, TutorsModule], controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}
