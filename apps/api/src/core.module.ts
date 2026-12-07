import { Module } from '@nestjs/common';
import { AuditModule } from './common/audit.service';
import { PrismaModule } from './common/prisma.service';
import { FilesModule } from './modules/files/files.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { RealtimeModule } from './modules/realtime/realtime.service';

/** Các module hạ tầng dùng chung cho cả API và worker. */
@Module({ imports: [PrismaModule, AuditModule, RealtimeModule, FilesModule, NotificationsModule, PaymentsModule] })
export class CoreModule {}
