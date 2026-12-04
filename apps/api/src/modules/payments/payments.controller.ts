import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { ApiBody, ApiCookieAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  checkoutRequestSchema,
  paginationQuerySchema,
  uuidParamSchema,
  type CheckoutRequest,
  type CheckoutResponse,
  type Paginated,
  type PaginationQuery,
  type PaymentsInfoDto,
  type PurchaseDto,
} from '@jackpot/shared';
import { CurrentUserId, Public } from '../../common/auth.decorators.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('payments')
@ApiCookieAuth('jackpot_session')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** Whether the store is open, and the credit packs for sale. */
  @Public()
  @Get()
  info(): Promise<PaymentsInfoDto> {
    return this.payments.info();
  }

  /** Creates a pending purchase and a Stripe Checkout Session; redirect the browser to `url`. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('checkout')
  @ApiBody({ schema: z.toJSONSchema(checkoutRequestSchema, { io: 'input' }) as object })
  checkout(@CurrentUserId() userId: string, @Body({ schema: checkoutRequestSchema }) body: CheckoutRequest): Promise<CheckoutResponse> {
    return this.payments.createCheckout(userId, body.packId);
  }

  @Get('purchases')
  purchases(@CurrentUserId() userId: string, @Query({ schema: paginationQuerySchema }) page: PaginationQuery): Promise<Paginated<PurchaseDto>> {
    return this.payments.listPurchases(userId, page);
  }

  /** Poll after returning from Checkout until `status` is COMPLETED. */
  @Get('purchases/:purchaseId')
  purchase(@CurrentUserId() userId: string, @Param('purchaseId', { schema: uuidParamSchema }) purchaseId: string): Promise<PurchaseDto> {
    return this.payments.getPurchase(userId, purchaseId);
  }

  /** Stripe webhook endpoint. Authenticated by the Stripe-Signature header, not a session. */
  @Public()
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature: string | undefined) {
    const event = this.payments.verifyWebhook(req.rawBody, signature);
    await this.payments.handleEvent(event);
    return { received: true };
  }
}
