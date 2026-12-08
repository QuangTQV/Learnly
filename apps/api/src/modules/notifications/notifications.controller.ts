import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { pushSubscriptionSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('cursor') cursor?: string) {
    return this.service.list(user.id, cursor);
  }

  @Post('read-all')
  async readAll(@CurrentUser() user: AuthUser) {
    await this.service.markAllRead(user.id);
    return { ok: true };
  }

  @Post(':id/read')
  async read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.service.markRead(user.id, id);
    return { ok: true };
  }
}

@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Public()
  @Get('config')
  config() { return this.push.publicConfig(); }

  @Get('status')
  async status(@CurrentUser() user: AuthUser) { return { ...this.push.publicConfig(), devices: await this.push.count(user.id) }; }

  @Post('subscribe')
  subscribe(@CurrentUser() user: AuthUser, @Body(new ZodPipe(pushSubscriptionSchema)) body: z.infer<typeof pushSubscriptionSchema>, @Headers('user-agent') ua?: string) {
    return this.push.subscribe(user.id, body, ua);
  }

  @Post('unsubscribe')
  unsubscribe(@CurrentUser() user: AuthUser, @Body(new ZodPipe(pushSubscriptionSchema.pick({ endpoint: true }))) body: { endpoint: string }) {
    return this.push.unsubscribe(user.id, body.endpoint);
  }
}
