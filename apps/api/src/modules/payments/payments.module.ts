import { Body, Controller, Get, Global, HttpCode, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AuthUser, CurrentUser, Public } from '../../common/auth';
import { PaymentsService } from './payments.service';

@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('orders/mine')
  mine(@CurrentUser() user: AuthUser) { return this.payments.listMine(user.id); }

  @Post('orders/:id/checkout')
  checkout(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.payments.checkout(user.id, id); }

  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('payments/payos/webhook')
  webhook(@Body() body: { data?: Record<string, unknown>; signature?: string }) { return this.payments.handlePayosWebhook(body); }
}

@Global()
@Module({ controllers: [PaymentsController], providers: [PaymentsService], exports: [PaymentsService] })
export class PaymentsModule {}
