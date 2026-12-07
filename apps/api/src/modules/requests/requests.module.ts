import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  acceptApplicationSchema, applySchema, inviteSchema, learningRequestSchema, tutorConfirmSchema,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { MatchingModule } from '../matching/matching.module';
import { MessagingModule } from '../messaging/messaging.module';
import { StudentsModule } from '../students/students.module';
import { TutorsModule } from '../tutors/tutors.module';
import { RequestsService } from './requests.service';

@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(learningRequestSchema)) body: z.infer<typeof learningRequestSchema>) {
    return this.requests.create(user, body);
  }

  @Get('mine')
  mine(@CurrentUser() user: AuthUser) { return this.requests.listMine(user.id); }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.detail(user.id, id); }

  @Post(':id/invite')
  invite(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inviteSchema)) body: z.infer<typeof inviteSchema>) {
    return this.requests.invite(user, id, body.tutorId, body.message);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.cancel(user.id, id); }

  @Post(':id/reopen')
  reopen(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.reopen(user.id, id); }

  @Post(':id/refresh-suggestions')
  refresh(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.refreshSuggestions(user.id, id); }
}

@Controller('applications')
export class ApplicationsController {
  constructor(private readonly requests: RequestsService) {}

  @Post(':id/accept')
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(acceptApplicationSchema)) body: z.infer<typeof acceptApplicationSchema>) {
    return this.requests.accept(user, id, body.trialStartsAt);
  }

  @Post(':id/decline')
  decline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.parentDecline(user.id, id); }

  @Roles('TUTOR')
  @Post(':id/tutor-confirm')
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(tutorConfirmSchema)) body: z.infer<typeof tutorConfirmSchema>) {
    return this.requests.tutorConfirm(user.id, id, body);
  }

  @Roles('TUTOR')
  @Post(':id/tutor-decline')
  tutorDecline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.requests.tutorDecline(user.id, id); }
}

@Roles('TUTOR')
@Controller('tutor')
export class TutorRequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Get('requests/feed')
  feed(@CurrentUser() user: AuthUser) { return this.requests.feed(user.id); }

  @Throttle({ default: { limit: 20, ttl: 3600_000 } })
  @Post('requests/:id/apply')
  apply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(applySchema)) body: z.infer<typeof applySchema>) {
    return this.requests.apply(user.id, id, body);
  }

  @Get('applications')
  applications(@CurrentUser() user: AuthUser) { return this.requests.myApplications(user.id); }
}

@Module({
  imports: [CatalogModule, StudentsModule, MatchingModule, MessagingModule, TutorsModule],
  controllers: [RequestsController, ApplicationsController, TutorRequestsController],
  providers: [RequestsService],
  exports: [RequestsService],
})
export class RequestsModule {}
