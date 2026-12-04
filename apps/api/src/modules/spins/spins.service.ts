import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { cryptoRandomInt, isAllowedBet, playSpin, type RandomInt } from '@jackpot/game-engine';
import type { Paginated, PaginationQuery, SpinDto } from '@jackpot/shared';
import type { Redis } from 'ioredis';
import { ApiException, accountSuspended } from '../../common/api-exception.js';
import { toCredits } from '../../common/credits.js';
import { uuidv7 } from '../../common/uuidv7.js';
import { isUniqueViolation, PrismaService } from '../../database/prisma.service.js';
import type { Spin } from '../../generated/prisma/client.js';
import { REDIS } from '../../redis/redis.module.js';
import { GameService } from '../game/game.service.js';
import { WalletService } from '../wallet/wallet.service.js';

/** Injection token for the RNG. Production: crypto.randomInt. Tests may override. */
export const SPIN_RNG = Symbol('SPIN_RNG');
export const spinRngProvider = { provide: SPIN_RNG, useValue: cryptoRandomInt };

const IDEMPOTENCY_CACHE_TTL_SECONDS = 24 * 60 * 60;

export interface SpinCommand {
  userId: string;
  gameIdOrSlug: string;
  betAmount: number;
  idempotencyKey: string;
}

@Injectable()
export class SpinsService {
  private readonly logger = new Logger(SpinsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
    private readonly games: GameService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(SPIN_RNG) private readonly rng: RandomInt,
  ) {}

  /**
   * Plays exactly one spin per (user, idempotency key).
   *
   * The debit, outcome, spin record, reward and ledger rows are written in ONE
   * transaction: either all of it is persisted or none of it. A retry with the
   * same key (network retry, refresh, double click, a concurrent duplicate)
   * returns the persisted spin and never debits again. Postgres' unique
   * (user_id, idempotency_key) constraint is the source of truth; Redis is
   * only a fast path.
   */
  async spin(cmd: SpinCommand): Promise<SpinDto> {
    const replay = await this.findReplay(cmd);
    if (replay) return replay;

    const user = await this.prisma.user.findUnique({
      where: { id: cmd.userId },
      select: { suspendedAt: true },
    });
    if (user?.suspendedAt) throw accountSuspended();

    const playable = await this.games.getPlayable(cmd.gameIdOrSlug);
    if (!isAllowedBet(playable.config, cmd.betAmount)) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'INVALID_BET', `Bet must be one of: ${playable.config.bets.join(', ')}`, {
        allowedBets: playable.config.bets,
      });
    }

    let dto: SpinDto;
    try {
      dto = await this.prisma.$transaction(async (tx) => {
        const spinId = uuidv7();
        const bet = BigInt(cmd.betAmount);

        // 1. Deduct the bet (atomic, conditional; locks the wallet row until commit).
        const debited = await this.wallets.debit(tx, cmd.userId, {
          type: 'SPIN_DEDUCTION',
          amount: bet,
          referenceId: spinId,
          description: `Spin on ${playable.game.slug} v${playable.version}`,
        });

        // 2. Generate and evaluate the outcome with the CSPRNG. Only accepted
        //    (paid-for) spins ever draw an outcome, and every drawn outcome is
        //    persisted below: nothing is re-rolled or adjusted.
        const outcome = playSpin(playable.config, cmd.betAmount, this.rng);
        const payout = BigInt(outcome.payout);

        // 3. Credit the reward.
        const balanceAfter =
          payout > 0n
            ? (
                await this.wallets.credit(tx, debited.walletId, {
                  type: 'SPIN_REWARD',
                  amount: payout,
                  referenceId: spinId,
                  description: `${outcome.rule!.name} (${outcome.multiplier}x)`,
                })
              ).balance
            : debited.balance;

        // 4. Persist the spin. A duplicate key violates the unique constraint
        //    and rolls back everything above.
        const spin = await tx.spin.create({
          data: {
            id: spinId,
            userId: cmd.userId,
            gameId: playable.game.id,
            gameVersionId: playable.versionId,
            gameVersion: playable.version,
            idempotencyKey: cmd.idempotencyKey,
            betAmount: bet,
            reelResults: outcome.reels,
            multiplier: outcome.multiplier,
            winningRuleId: outcome.rule?.id ?? null,
            payoutAmount: payout,
            balanceAfter,
            status: 'COMPLETED',
          },
        });
        return this.toDto(spin);
      });
    } catch (error) {
      // A concurrent request with the same key won the race (or spent the
      // credits this duplicate would have needed): return its result.
      if (isUniqueViolation(error) || (error instanceof ApiException && error.code === 'INSUFFICIENT_CREDITS')) {
        const winner = await this.findReplay(cmd);
        if (winner) return winner;
      }
      throw error;
    }

    await this.cache(cmd, dto);
    return dto;
  }

  async list(userId: string, page: PaginationQuery): Promise<Paginated<SpinDto>> {
    const rows = await this.prisma.spin.findMany({
      where: { userId, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: page.limit + 1,
    });
    const items = rows.slice(0, page.limit);
    return {
      items: await Promise.all(items.map((s) => this.toDto(s))),
      nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null,
    };
  }

  async get(userId: string, spinId: string): Promise<SpinDto> {
    const spin = await this.prisma.spin.findFirst({
      where: { id: spinId, userId },
    });
    if (!spin) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Spin not found');
    return this.toDto(spin);
  }

  /** Previously persisted result for this key, verified to be the same request. */
  private async findReplay(cmd: SpinCommand): Promise<SpinDto | null> {
    const cached = await this.redis.get(this.cacheKey(cmd)).catch((err: unknown) => {
      this.logger.warn(`idempotency cache read failed: ${String(err)}`);
      return null;
    });
    let dto: SpinDto | null = cached ? (JSON.parse(cached) as SpinDto) : null;
    if (!dto) {
      const spin = await this.prisma.spin.findUnique({
        where: {
          userId_idempotencyKey: {
            userId: cmd.userId,
            idempotencyKey: cmd.idempotencyKey,
          },
        },
      });
      if (!spin) return null;
      dto = await this.toDto(spin);
      await this.cache(cmd, dto);
    }

    const game = await this.games.findGame(cmd.gameIdOrSlug).catch(() => null);
    if (dto.betAmount !== cmd.betAmount || game?.id !== dto.gameId) {
      throw new ApiException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different spin request',
      );
    }
    return dto;
  }

  private cacheKey(cmd: SpinCommand) {
    return `idem:spin:${cmd.userId}:${cmd.idempotencyKey}`;
  }

  private async cache(cmd: SpinCommand, dto: SpinDto) {
    await this.redis
      .set(this.cacheKey(cmd), JSON.stringify(dto), 'EX', IDEMPOTENCY_CACHE_TTL_SECONDS)
      .catch((err: unknown) => this.logger.warn(`idempotency cache write failed: ${String(err)}`));
  }

  private async toDto(spin: Spin): Promise<SpinDto> {
    const { config } = await this.games.getVersion(spin.gameVersionId);
    const rule = spin.winningRuleId ? config.paytable.find((r) => r.id === spin.winningRuleId) : undefined;
    return {
      id: spin.id,
      gameId: spin.gameId,
      gameVersion: spin.gameVersion,
      status: spin.status,
      betAmount: toCredits(spin.betAmount),
      reels: spin.reelResults as string[],
      isWinner: spin.payoutAmount > 0n,
      multiplier: spin.multiplier,
      winningRule: rule ? { id: rule.id, name: rule.name, tier: rule.tier } : null,
      payoutAmount: toCredits(spin.payoutAmount),
      balance: toCredits(spin.balanceAfter),
      createdAt: spin.createdAt.toISOString(),
    };
  }
}
