import {
  CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { createHash } from 'crypto';
import type { Request } from 'express';
import { config } from './config';
import { forbidden } from './errors';
import { PrismaService } from './prisma.service';

export interface AuthUser {
  id: string;
  roles: Role[];
  phoneVerified: boolean;
  sessionId: string;
}

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
/** Endpoint không bắt buộc đăng nhập (vẫn nhận diện user nếu có cookie). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Yêu cầu một trong các vai trò. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    req.user = (await this.resolveUser(req.cookies?.[config.sessionCookie])) ?? undefined;

    if (!req.user) {
      if (isPublic) return true;
      throw new UnauthorizedException({ message: 'Vui lòng đăng nhập' });
    }
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.some((r) => req.user!.roles.includes(r))) throw forbidden();
    return true;
  }

  async resolveUser(token: string | undefined): Promise<AuthUser | null> {
    if (!token) return null;
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { roles: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.status !== 'ACTIVE') return null;
    // Gia hạn trượt: chỉ ghi DB tối đa 1 lần/giờ
    if (Date.now() - session.lastUsedAt.getTime() > 3600_000) {
      await this.prisma.authSession.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date(), expiresAt: new Date(Date.now() + config.sessionTtlDays * 86400_000) },
      });
    }
    return {
      id: session.userId,
      roles: session.user.roles.map((r) => r.role),
      phoneVerified: !!session.user.phoneVerifiedAt,
      sessionId: session.id,
    };
  }
}

export function requirePhoneVerified(user: AuthUser) {
  if (!user.phoneVerified) throw forbidden('Vui lòng xác minh số điện thoại trước khi thực hiện thao tác này');
}
