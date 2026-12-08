import { Global, Module } from '@nestjs/common';
import { NotificationsController, PushController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

@Global()
@Module({ controllers: [NotificationsController, PushController], providers: [NotificationsService, PushService], exports: [NotificationsService, PushService] })
export class NotificationsModule {}
