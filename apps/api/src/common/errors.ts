import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

/** Lỗi nghiệp vụ trả về thông điệp tiếng Việt cho người dùng cuối. */
export const notFound = (what = 'Dữ liệu') => new NotFoundException({ message: `${what} không tồn tại` });
export const forbidden = (message = 'Bạn không có quyền thực hiện thao tác này') => new ForbiddenException({ message });
export const badRequest = (message: string) => new BadRequestException({ message });
export const conflict = (message: string) => new ConflictException({ message });
