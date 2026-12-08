import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  loginSchema, otpSendSchema, otpVerifySchema, registerSchema, resetPasswordSchema, updateMeSchema,
} from '@learnly/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public } from '../../common/auth';
import { config } from '../../common/config';
import { forbidden } from '../../common/errors';
import { ZodPipe } from '../../common/zod';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';

/** Giới hạn đăng nhập/đăng ký theo IP mỗi phút; mặc định 10, bộ test UI nâng lên qua AUTH_RATE_LIMIT_PER_MIN. */
const authLimit = () => Number(process.env.AUTH_RATE_LIMIT_PER_MIN ?? 10);

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly otp: OtpService) {}

  private async startSession(userId: string, req: Request, res: Response) {
    const token = await this.auth.createSession(userId, { userAgent: req.headers['user-agent'], ip: req.ip });
    res.cookie(config.sessionCookie, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: config.sessionTtlDays * 86400_000,
    });
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) body: z.infer<typeof registerSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.auth.register(body);
    await this.startSession(user.id, req, res);
    await this.otp.send(user.phone, 'VERIFY_PHONE').catch(() => undefined);
    return this.auth.me(user.id);
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.login(body.phone, body.password);
    await this.startSession(user.id, req, res);
    return this.auth.me(user.id);
  }

  @HttpCode(200)
  @Post('logout')
  async logout(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.revokeSession(user.sessionId);
    res.clearCookie(config.sessionCookie, { path: '/' });
    return { ok: true };
  }

  @Public()
  @Get('me')
  me(@CurrentUser() user?: AuthUser) {
    return user ? this.auth.me(user.id) : null;
  }

  @Patch('me')
  updateMe(@CurrentUser() user: AuthUser, @Body(new ZodPipe(updateMeSchema)) body: z.infer<typeof updateMeSchema>) {
    if (body.addRole && (body.addRole as string) === 'ADMIN') throw forbidden();
    return this.auth.updateMe(user.id, body);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('otp/send')
  async sendOtp(@Body(new ZodPipe(otpSendSchema)) body: z.infer<typeof otpSendSchema>, @CurrentUser() user?: AuthUser) {
    // Xác minh SĐT chỉ cho chính chủ đang đăng nhập; quên mật khẩu thì không cần đăng nhập
    if (body.purpose === 'VERIFY_PHONE') {
      if (!user) throw forbidden('Vui lòng đăng nhập');
      const me = await this.auth.me(user.id);
      if (me.phone !== body.phone) throw forbidden();
    }
    // Không tiết lộ SĐT có tồn tại hay không; cũng không gửi SMS (tốn phí) tới số chưa đăng ký
    if (body.purpose === 'RESET_PASSWORD' && !(await this.auth.phoneExists(body.phone))) return { ok: true };
    await this.otp.send(body.phone, body.purpose).catch((e) => {
      if (e?.status === 429) throw e;
    });
    return { ok: true };
  }

  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-phone')
  async verifyPhone(@CurrentUser() user: AuthUser, @Body(new ZodPipe(otpVerifySchema)) body: z.infer<typeof otpVerifySchema>) {
    await this.auth.verifyPhone(user.id, body.code);
    return this.auth.me(user.id);
  }

  @Public()
  @Throttle({ default: { limit: authLimit, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  async resetPassword(@Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>) {
    await this.auth.resetPassword(body.phone, body.code, body.newPassword);
    return { ok: true };
  }
}
