import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/** Chuyển lỗi DB thành lỗi nghiệp vụ dễ hiểu; không lộ chi tiết nội bộ. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const payload = typeof body === 'string' ? { message: body } : body;
      return res.status(exception.getStatus()).json(payload);
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') return res.status(409).json({ message: 'Dữ liệu đã tồn tại' });
      if (exception.code === 'P2025') return res.status(404).json({ message: 'Không tìm thấy dữ liệu' });
    }
    if (isOverlapViolation(exception)) {
      return res.status(409).json({ message: 'Gia sư đã có buổi học khác trùng thời gian này' });
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: 'Đã có lỗi xảy ra, vui lòng thử lại' });
  }
}

export function isOverlapViolation(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : '';
  return msg.includes('lesson_sessions_no_overlap') || msg.includes('23P01');
}
