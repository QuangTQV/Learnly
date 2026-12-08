import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { sendMessageSchema } from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { MessagingService } from './messaging.service';

@Controller('conversations')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) { return this.messaging.list(user.id); }

  @Get('unread')
  unread(@CurrentUser() user: AuthUser) { return this.messaging.unreadTotal(user.id); }

  @Get(':id/messages')
  messages(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('before') before?: string) {
    return this.messaging.messages(user.id, id, before);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':id/messages')
  send(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendMessageSchema)) body: z.infer<typeof sendMessageSchema>) {
    return this.messaging.send(user.id, id, body.body, body.fileIds);
  }

  @Get(':id/read-state')
  readState(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.messaging.readState(user.id, id);
  }

  /** Mở (hoặc lấy lại) cuộc trò chuyện với đội ngũ Learnly */
  @Post('support')
  support(@CurrentUser() user: AuthUser) { return this.messaging.openSupport(user.id); }

  @Post(':id/read')
  read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.messaging.markRead(user.id, id);
  }
}

@Roles('ADMIN')
@Controller('admin/support')
export class SupportAdminController {
  constructor(private readonly messaging: MessagingService) {}

  @Get()
  inbox() { return this.messaging.supportInbox(); }

  @Get(':id/messages')
  messages(@Param('id', ParseUUIDPipe) id: string, @Query('before') before?: string) { return this.messaging.supportMessages(id, before); }

  @Post(':id/messages')
  reply(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(sendMessageSchema)) body: z.infer<typeof sendMessageSchema>) {
    return this.messaging.supportReply(user.id, id, body.body, body.fileIds);
  }
}

@Module({ imports: [CatalogModule], controllers: [MessagingController, SupportAdminController], providers: [MessagingService], exports: [MessagingService] })
export class MessagingModule {}
