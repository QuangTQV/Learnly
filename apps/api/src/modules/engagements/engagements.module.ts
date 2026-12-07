import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  addSessionSchema, cancelSessionSchema, completeSessionSchema, endEngagementSchema, trialDecisionSchema,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { MessagingModule } from '../messaging/messaging.module';
import { EngagementsService } from './engagements.service';

@Controller()
export class EngagementsController {
  constructor(private readonly service: EngagementsService) {}

  @Get('engagements')
  list(@CurrentUser() user: AuthUser) { return this.service.list(user.id); }

  @Get('engagements/:id')
  detail(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.service.detail(user.id, id); }

  @Post('engagements/:id/trial-decision')
  trialDecision(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(trialDecisionSchema)) body: z.infer<typeof trialDecisionSchema>) {
    return this.service.trialDecision(user, id, body);
  }

  @Post('engagements/:id/sessions')
  addSession(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(addSessionSchema)) body: z.infer<typeof addSessionSchema>) {
    return this.service.addSession(user.id, id, body.startsAt);
  }

  @Post('engagements/:id/end')
  end(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(endEngagementSchema)) body: z.infer<typeof endEngagementSchema>) {
    return this.service.end(user.id, id, body.reason);
  }

  @Post('sessions/:id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(completeSessionSchema)) body: z.infer<typeof completeSessionSchema>) {
    return this.service.completeSession(user.id, id, body);
  }

  @Post('sessions/:id/confirm')
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.service.confirmSession(user.id, id); }

  @Post('sessions/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSessionSchema)) body: z.infer<typeof cancelSessionSchema>) {
    return this.service.cancelSession(user.id, id, body.reason);
  }
}

@Module({ imports: [CatalogModule, MessagingModule], controllers: [EngagementsController], providers: [EngagementsService], exports: [EngagementsService] })
export class EngagementsModule {}
