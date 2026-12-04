import { Body, Controller, Get, Headers, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  IDEMPOTENCY_HEADER,
  idempotencyKeySchema,
  paginationQuerySchema,
  spinRequestSchema,
  uuidParamSchema,
  type Paginated,
  type PaginationQuery,
  type SpinDto,
  type SpinRequest,
} from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { CurrentUserId } from '../../common/auth.decorators.js';
import { SpinsService } from './spins.service.js';

// Resolved per request (not at import time) so the validated .env value is used.
const spinsPerSecond = () => Number(process.env.SPIN_RATE_LIMIT_PER_SECOND ?? 5);

@ApiTags('spins')
@ApiCookieAuth('jackpot_session')
@Controller()
export class SpinsController {
  constructor(private readonly spins: SpinsService) {}

  @Post('games/:gameId/spins')
  @Throttle({ default: { limit: spinsPerSecond, ttl: 1000 } })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Client-generated UUID per spin attempt. Retries MUST reuse the same key.',
  })
  @ApiBody({ schema: z.toJSONSchema(spinRequestSchema, { io: 'input' }) as object })
  spin(
    @CurrentUserId() userId: string,
    @Param('gameId') gameId: string,
    @Headers(IDEMPOTENCY_HEADER) idempotencyKey: string | undefined,
    @Body({ schema: spinRequestSchema }) body: SpinRequest,
  ): Promise<SpinDto> {
    if (!idempotencyKey) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'IDEMPOTENCY_KEY_REQUIRED', 'The Idempotency-Key header is required');
    }
    if (!idempotencyKeySchema.safeParse(idempotencyKey).success) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Idempotency-Key must be a UUID');
    }
    return this.spins.spin({ userId, gameIdOrSlug: gameId, betAmount: body.betAmount, idempotencyKey: idempotencyKey.toLowerCase() });
  }

  /** Newest first. `GET /spins?limit=1` returns the last spin (used to restore the machine after a refresh). */
  @Get('spins')
  list(
    @CurrentUserId() userId: string,
    @Query({ schema: paginationQuerySchema }) page: PaginationQuery,
  ): Promise<Paginated<SpinDto>> {
    return this.spins.list(userId, page);
  }

  @Get('spins/:spinId')
  get(@CurrentUserId() userId: string, @Param('spinId', { schema: uuidParamSchema }) spinId: string): Promise<SpinDto> {
    return this.spins.get(userId, spinId);
  }
}
