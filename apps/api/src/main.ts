import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { assertProductionConfig, config } from './common/config';

async function bootstrap() {
  assertProductionConfig();
  const app = configureApp(await NestFactory.create(AppModule));
  await app.listen(config.port);
  Logger.log(`API chạy tại http://localhost:${config.port}/api`, 'Bootstrap');
}
bootstrap();
