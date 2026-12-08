import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CV_MAX_BYTES } from './cv-text';
import {
  aiLessonPlanSchema, aiProfileWriterSchema, aiRequestAssistSchema, aiSessionNoteSchema, aiShareSchema, aiWorksheetSchema,
} from '@learnly/shared';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { AuthUser, CurrentUser, Roles } from '../../common/auth';
import { config } from '../../common/config';
import { ZodPipe } from '../../common/zod';
import { CatalogModule } from '../catalog/catalog.module';
import { AiService } from './ai.service';
import { LLM_PROVIDER } from './llm';
import { createLlmProvider } from './providers';

// Mỗi lượt AI tốn tiền: giới hạn tốc độ chặt hơn API thường (ngoài hạn mức theo ngày)
const AI_THROTTLE = { default: { limit: 6, ttl: 60_000 } };

@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser) { return this.ai.status(user); }

  @Roles('TUTOR') @Throttle(AI_THROTTLE) @Post('lesson-plan')
  lessonPlan(@CurrentUser() user: AuthUser, @Body(new ZodPipe(aiLessonPlanSchema)) body: z.infer<typeof aiLessonPlanSchema>) { return this.ai.lessonPlan(user, body); }

  @Roles('TUTOR') @Throttle(AI_THROTTLE) @Post('worksheet')
  worksheet(@CurrentUser() user: AuthUser, @Body(new ZodPipe(aiWorksheetSchema)) body: z.infer<typeof aiWorksheetSchema>) { return this.ai.worksheet(user, body); }

  @Roles('TUTOR') @Throttle(AI_THROTTLE) @Post('session-note')
  sessionNote(@CurrentUser() user: AuthUser, @Body(new ZodPipe(aiSessionNoteSchema)) body: z.infer<typeof aiSessionNoteSchema>) { return this.ai.sessionNote(user, body); }

  @Roles('TUTOR') @Throttle(AI_THROTTLE) @Post('profile-writer')
  profileWriter(@CurrentUser() user: AuthUser, @Body(new ZodPipe(aiProfileWriterSchema)) body: z.infer<typeof aiProfileWriterSchema>) { return this.ai.profileWriter(user, body); }

  /** Tải CV lên (PDF/Word/ảnh) → gợi ý điền hồ sơ; file không được lưu lại. */
  @Roles('TUTOR') @Throttle(AI_THROTTLE) @Post('cv-import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CV_MAX_BYTES } }))
  cvImport(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined) { return this.ai.cvImport(user, file); }

  @Roles('PARENT', 'STUDENT') @Throttle(AI_THROTTLE) @Post('request-assist')
  requestAssist(@CurrentUser() user: AuthUser, @Body(new ZodPipe(aiRequestAssistSchema)) body: z.infer<typeof aiRequestAssistSchema>) { return this.ai.requestAssist(user, body); }

  @Get('engagements/:id/progress-report')
  getReport(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.getProgressReport(user, id); }

  @Throttle(AI_THROTTLE) @Post('engagements/:id/progress-report')
  generateReport(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.generateProgressReport(user, id); }

  @Get('engagements/:id/shared')
  shared(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.sharedForEngagement(user, id); }

  @Roles('TUTOR') @Get('library')
  library(@CurrentUser() user: AuthUser, @Query('feature') feature?: string) { return this.ai.library(user, feature); }

  @Get('generations/:id')
  generation(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.generation(user, id); }

  @Roles('TUTOR') @Post('generations/:id/save')
  save(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.setSaved(user, id, true); }

  @Roles('TUTOR') @Delete('generations/:id/save')
  unsave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.ai.setSaved(user, id, false); }

  @Roles('TUTOR') @Post('generations/:id/share')
  share(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(aiShareSchema)) body: z.infer<typeof aiShareSchema>) {
    return this.ai.share(user, id, body.engagementId);
  }

  @Roles('ADMIN') @Get('admin/usage')
  adminUsage() { return this.ai.adminUsage(); }
}

@Module({
  imports: [CatalogModule],
  controllers: [AiController],
  providers: [AiService, { provide: LLM_PROVIDER, useFactory: createLlmProvider }],
})
export class AiModule {}
