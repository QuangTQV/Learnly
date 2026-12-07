import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../../common/auth';
import { NotificationsService } from './notifications.service';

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
