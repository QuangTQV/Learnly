import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard, Public } from './common/auth';
import { AllExceptionsFilter } from './common/exception.filter';
import { PrismaService } from './common/prisma.service';
import { CoreModule } from './core.module';
import { AiModule } from './modules/ai/ai.module';
import { ClassroomModule } from './modules/classroom/classroom.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { EngagementsModule } from './modules/engagements/engagements.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { RealtimeGateway } from './modules/realtime/realtime.gateway';
import { RequestsModule } from './modules/requests/requests.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { StudentsModule } from './modules/students/students.module';
import { TrustModule } from './modules/trust/trust.module';
import { TutorsModule } from './modules/tutors/tutors.module';

@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Public()
  @Get()
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  }
}

@Module({
  imports: [
    CoreModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN ?? 300) }]),
    AuthModule, CatalogModule, StudentsModule, TutorsModule, RequestsModule, EngagementsModule,
    MessagingModule, ReviewsModule, TrustModule, AdminModule, AiModule, ClassroomModule,
  ],
  controllers: [HealthController],
  providers: [
    AuthGuard,
    RealtimeGateway,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
