import { Injectable } from '@nestjs/common';
import { FilePurpose } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { AuthUser } from '../../common/auth';
import { AuditService } from '../../common/audit.service';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { createStorage } from './storage';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Nhận diện loại file bằng magic bytes, không tin MIME do client gửi. */
function sniffMime(buf: Buffer): string | null {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

@Injectable()
export class FilesService {
  private readonly storage = createStorage();

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async upload(ownerUserId: string, purpose: FilePurpose, data: Buffer) {
    if (data.length > MAX_FILE_BYTES) throw badRequest('File tối đa 5MB');
    const mime = sniffMime(data);
    if (!mime) throw badRequest('Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc PDF');
    if (purpose === 'AVATAR' && mime === 'application/pdf') throw badRequest('Ảnh đại diện phải là file ảnh');
    const visibility = purpose === 'AVATAR' ? 'PUBLIC' : 'PRIVATE';
    const id = randomUUID();
    const storageKey = `${visibility.toLowerCase()}/${purpose.toLowerCase()}/${id}.${EXT[mime]}`;
    await this.storage.put(storageKey, data, mime);
    return this.prisma.fileObject.create({
      data: {
        id, ownerUserId, storageKey, mimeType: mime, sizeBytes: data.length,
        sha256: createHash('sha256').update(data).digest('hex'), visibility, purpose,
      },
      select: { id: true, mimeType: true, sizeBytes: true, purpose: true },
    });
  }

  publicUrl(fileId: string | null | undefined) {
    return fileId ? `/api/files/${fileId}` : null;
  }

  async assertOwnedPublic(fileId: string, userId: string) {
    const f = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!f || f.ownerUserId !== userId || f.visibility !== 'PUBLIC' || f.deletedAt) throw badRequest('File không hợp lệ');
  }

  async assertOwnedPrivate(fileIds: string[], userId: string, purpose: 'CREDENTIAL' | 'HOMEWORK' | 'CHAT' = 'CREDENTIAL') {
    const files = await this.prisma.fileObject.findMany({
      where: { id: { in: fileIds }, ownerUserId: userId, purpose, deletedAt: null },
    });
    if (files.length !== new Set(fileIds).size) {
      throw badRequest(purpose === 'HOMEWORK' ? 'Ảnh bài làm không hợp lệ' : purpose === 'CHAT' ? 'Tệp đính kèm không hợp lệ' : 'File giấy tờ không hợp lệ');
    }
  }

  /** Ảnh bài làm: gia sư và phụ huynh/người giám hộ của lớp được xem. */
  private async canReadHomework(fileId: string, userId: string) {
    const sub = await this.prisma.homeworkSubmission.findFirst({
      where: { fileIds: { has: fileId } },
      include: { engagement: { include: { student: { include: { guardians: true } } } } },
    });
    if (!sub) return false;
    const e = sub.engagement;
    return e.tutorId === userId || e.payerUserId === userId || e.student.guardians.some((g) => g.guardianUserId === userId);
  }

  /** Tệp gửi trong tin nhắn: người trong cuộc trò chuyện (kể cả chủ hội thoại hỗ trợ) được xem. */
  private async canReadChat(fileId: string, userId: string) {
    const m = await this.prisma.message.findFirst({
      where: { fileIds: { has: fileId } },
      select: { conversation: { select: { supportUserId: true, participants: { where: { userId }, select: { userId: true } } } } },
    });
    return !!m && (m.conversation.participants.length > 0 || m.conversation.supportUserId === userId);
  }

  async read(fileId: string, user: AuthUser | undefined, ip?: string) {
    const f = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!f || f.deletedAt) throw notFound('File');
    if (f.visibility === 'PRIVATE') {
      const isOwner = user?.id === f.ownerUserId;
      const isAdmin = !!user?.roles.includes('ADMIN');
      const isClassMember = !isOwner && !!user && (
        (f.purpose === 'HOMEWORK' && (await this.canReadHomework(f.id, user.id)))
        || (f.purpose === 'CHAT' && (await this.canReadChat(f.id, user.id))));
      if (!isOwner && !isAdmin && !isClassMember) throw forbidden();
      // Mọi lượt admin xem giấy tờ cá nhân đều được ghi lại
      if (isAdmin && !isOwner && !isClassMember) {
        await this.audit.log({ actorId: user!.id, action: 'file.view', entityType: 'file', entityId: f.id, ip });
      }
    }
    return { file: f, data: await this.storage.get(f.storageKey) };
  }

  /** Xóa vĩnh viễn nội dung file (dùng cho ảnh CCCD sau khi đã xác minh). */
  async purge(fileId: string) {
    const f = await this.prisma.fileObject.findUnique({ where: { id: fileId } });
    if (!f || f.deletedAt) return;
    await this.storage.delete(f.storageKey);
    await this.prisma.fileObject.update({ where: { id: fileId }, data: { deletedAt: new Date() } });
  }
}
