import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { FilesService, MAX_FILE_BYTES } from './files.service';

@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Query('purpose') purpose: string) {
    if (!file) throw badRequest('Chưa chọn file');
    if (purpose !== 'AVATAR' && purpose !== 'CREDENTIAL' && purpose !== 'HOMEWORK' && purpose !== 'CHAT') throw badRequest('Loại file không hợp lệ');
    return this.files.upload(user.id, purpose, file.buffer);
  }

  @Public()
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser | undefined, @Req() req: Request, @Res() res: Response) {
    const { file, data } = await this.files.read(id, user, req.ip);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', file.visibility === 'PUBLIC' ? 'public, max-age=86400' : 'private, no-store');
    res.send(data);
  }
}
