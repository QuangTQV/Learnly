import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { assertProductionConfig } from './common/config';
import { CoreModule } from './core.module';
import { JobsModule } from './modules/jobs/jobs.module';

@Module({ imports: [CoreModule, ScheduleModule.forRoot(), JobsModule] })
class WorkerModule {}

async function bootstrap() {
  assertProductionConfig();
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  Logger.log('Worker đang chạy (job định kỳ, email)', 'Worker');
}
bootstrap();
