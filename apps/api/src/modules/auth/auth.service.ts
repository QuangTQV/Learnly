import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { slugify } from '@learnly/shared';
import { hashToken } from '../../common/auth';
import { config } from '../../common/config';
import { badRequest, conflict, notFound } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { FilesService } from '../files/files.service';
import { OtpService } from './otp.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly files: FilesService,
  ) {}

  async register(input: { phone: string; password: string; fullName: string; role: 'PARENT' | 'TUTOR' | 'STUDENT' }) {
    const exists = await this.prisma.user.findUnique({ where: { phone: input.phone } });
    if (exists) throw conflict('Số điện thoại đã được đăng ký. Vui lòng đăng nhập.');
    const user = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          phone: input.phone,
          fullName: input.fullName,
          passwordHash: await argon2.hash(input.password),
          termsAcceptedAt: new Date(),
          roles: { create: { role: input.role } },
        },
      });
      if (input.role === 'TUTOR') await this.ensureTutorProfile(tx, user.id, user.fullName);
      return user;
    });
    return user;
  }

  async ensureTutorProfile(tx: Pick<PrismaService, 'tutorProfile'>, userId: string, fullName: string) {
    const slug = `${slugify(fullName)}-${randomBytes(3).toString('hex')}`;
    await tx.tutorProfile.upsert({ where: { userId }, update: {}, create: { userId, slug } });
  }

  async login(phone: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    // Luôn chạy verify để thời gian phản hồi giống nhau (tránh dò SĐT)
    const ok = user ? await argon2.verify(user.passwordHash, password) : await argon2.verify(await DUMMY_HASH_PROMISE, password).then(() => false);
    if (!user || !ok) throw new UnauthorizedException({ message: 'Số điện thoại hoặc mật khẩu không đúng' });
    if (user.status !== 'ACTIVE') throw new UnauthorizedException({ message: 'Tài khoản đang bị khóa. Liên hệ hỗ trợ để được giúp đỡ.' });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return user;
  }

  async createSession(userId: string, meta: { userAgent?: string; ip?: string }) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.authSession.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        userAgent: meta.userAgent?.slice(0, 300),
        ip: meta.ip,
        expiresAt: new Date(Date.now() + config.sessionTtlDays * 86400_000),
      },
    });
    return token;
  }

  async phoneExists(phone: string) {
    return !!(await this.prisma.user.findUnique({ where: { phone }, select: { id: true } }));
  }

  revokeSession(sessionId: string) {
    return this.prisma.authSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
  }

  async verifyPhone(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.phoneVerifiedAt) return;
    await this.otp.verify(user.phone, 'VERIFY_PHONE', code);
    await this.prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } });
  }

  async resetPassword(phone: string, code: string, newPassword: string) {
    await this.otp.verify(phone, 'RESET_PASSWORD', code);
    const user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user) throw notFound('Tài khoản');
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        // Nhận được OTP qua SMS cũng chứng minh sở hữu SĐT
        data: { passwordHash: await argon2.hash(newPassword), phoneVerifiedAt: user.phoneVerifiedAt ?? new Date() },
      }),
      // Đăng xuất mọi thiết bị khi đổi mật khẩu
      this.prisma.authSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { roles: true, tutorProfile: { select: { status: true, slug: true } } },
    });
    return {
      id: user.id,
      phone: user.phone,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: this.files.publicUrl(user.avatarFileId),
      roles: user.roles.map((r) => r.role),
      phoneVerified: !!user.phoneVerifiedAt,
      tutor: user.tutorProfile,
    };
  }

  async updateMe(userId: string, input: { fullName?: string; email?: string | null; avatarFileId?: string | null; addRole?: Role }) {
    if (input.avatarFileId) await this.files.assertOwnedPublic(input.avatarFileId, userId);
    if (input.fullName !== undefined) {
      // Họ tên đã đối chiếu với CCCD là căn cứ chống mạo danh (tên tài khoản nhận học phí, hồ sơ) → không tự đổi được
      const [me, tutor] = await Promise.all([
        this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true } }),
        this.prisma.tutorProfile.findUnique({ where: { userId }, select: { verifiedBadges: true } }),
      ]);
      if (tutor?.verifiedBadges.includes('IDENTITY') && input.fullName.trim() !== me.fullName) {
        throw badRequest('Họ tên đã được xác minh theo CCCD nên không thể tự thay đổi. Vui lòng liên hệ Learnly nếu cần sửa.');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: { fullName: input.fullName, email: input.email, avatarFileId: input.avatarFileId },
      });
      if (input.addRole) {
        await tx.userRole.upsert({
          where: { userId_role: { userId, role: input.addRole } },
          update: {},
          create: { userId, role: input.addRole },
        });
        if (input.addRole === 'TUTOR') await this.ensureTutorProfile(tx, userId, user.fullName);
      }
    });
    return this.me(userId);
  }
}

// Hash ngẫu nhiên, chỉ dùng để cân bằng thời gian phản hồi khi SĐT không tồn tại.
const DUMMY_HASH_PROMISE = argon2.hash(randomBytes(16).toString('hex'));
