import { HttpStatus, Injectable } from '@nestjs/common';
import type { Paginated, PaginationQuery, WalletDto, WalletTransactionDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { toCredits } from '../../common/credits.js';
import { uuidv7 } from '../../common/uuidv7.js';
import { PrismaService, type Tx } from '../../database/prisma.service.js';
import type { WalletTransactionType } from '../../generated/prisma/client.js';

interface LedgerEntry {
  type: WalletTransactionType;
  /** Positive amount; the direction comes from debit/credit. */
  amount: bigint;
  referenceId?: string;
  description?: string;
}

/**
 * The only code that changes wallet balances. Every method takes the caller's
 * transaction client: a balance change and its immutable ledger row are always
 * written in the same transaction, so `balance == SUM(ledger.amount)` holds.
 */
@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async open(tx: Tx, userId: string, initialCredits: bigint) {
    const wallet = await tx.wallet.create({
      data: { userId, balance: initialCredits },
    });
    // An empty wallet has no ledger rows (the ledger never records zero amounts).
    if (initialCredits === 0n) return wallet;
    await tx.walletTransaction.create({
      data: {
        id: uuidv7(),
        walletId: wallet.id,
        type: 'INITIAL_CREDIT',
        amount: initialCredits,
        balanceAfter: initialCredits,
        description: 'Welcome credits',
      },
    });
    return wallet;
  }

  /**
   * Atomic conditional debit: one UPDATE that succeeds only if the balance
   * covers the amount. The row lock it takes serializes concurrent spins on the
   * same wallet until the surrounding transaction ends, so two requests can
   * never spend the same credits.
   */
  async debit(tx: Tx, userId: string, entry: LedgerEntry): Promise<{ walletId: string; balance: bigint }> {
    this.assertPositive(entry.amount);
    const rows = await tx.$queryRaw<Array<{ id: string; balance: bigint }>>`
      UPDATE "wallets"
         SET "balance" = "balance" - ${entry.amount}, "updated_at" = now()
       WHERE "user_id" = ${userId}::uuid AND "balance" >= ${entry.amount}
   RETURNING "id", "balance"`;
    const row = rows[0];
    if (!row) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'INSUFFICIENT_CREDITS', 'Not enough credits for this bet');
    }
    await this.record(tx, row.id, -entry.amount, row.balance, entry);
    return { walletId: row.id, balance: row.balance };
  }

  /**
   * Takes back up to `entry.amount`, never below zero: for reversing a purchase
   * whose credits may already be spent. Returns how much was actually taken
   * (no ledger row when that is 0, since the ledger never records zero amounts).
   */
  async debitUpTo(tx: Tx, userId: string, entry: LedgerEntry): Promise<{ walletId: string; taken: bigint; balance: bigint }> {
    this.assertPositive(entry.amount);
    const rows = await tx.$queryRaw<Array<{ id: string; balance: bigint; taken: bigint }>>`
      WITH w AS (SELECT "id", "balance" FROM "wallets" WHERE "user_id" = ${userId}::uuid FOR UPDATE)
      UPDATE "wallets"
         SET "balance" = "wallets"."balance" - LEAST(w."balance", ${entry.amount}),
             "updated_at" = CASE WHEN w."balance" > 0 THEN now() ELSE "wallets"."updated_at" END
        FROM w
       WHERE "wallets"."id" = w."id"
   RETURNING "wallets"."id", "wallets"."balance", LEAST(w."balance", ${entry.amount}) AS "taken"`;
    const row = rows[0];
    if (!row) throw new Error(`wallet for user ${userId} not found`);
    if (row.taken > 0n) await this.record(tx, row.id, -row.taken, row.balance, entry);
    return { walletId: row.id, taken: row.taken, balance: row.balance };
  }

  async credit(tx: Tx, walletId: string, entry: LedgerEntry): Promise<{ walletId: string; balance: bigint }> {
    this.assertPositive(entry.amount);
    const rows = await tx.$queryRaw<Array<{ balance: bigint }>>`
      UPDATE "wallets"
         SET "balance" = "balance" + ${entry.amount}, "updated_at" = now()
       WHERE "id" = ${walletId}::uuid
   RETURNING "balance"`;
    const row = rows[0];
    if (!row) throw new Error(`wallet ${walletId} not found`);
    await this.record(tx, walletId, entry.amount, row.balance, entry);
    return { walletId, balance: row.balance };
  }

  async getForUser(userId: string): Promise<WalletDto> {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId } });
    if (!wallet) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Wallet not found');
    return {
      balance: toCredits(wallet.balance),
      updatedAt: wallet.updatedAt.toISOString(),
    };
  }

  async listTransactions(userId: string, page: PaginationQuery): Promise<Paginated<WalletTransactionDto>> {
    const rows = await this.prisma.walletTransaction.findMany({
      where: {
        wallet: { userId },
        ...(page.cursor ? { id: { lt: page.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: page.limit + 1,
    });
    const items = rows.slice(0, page.limit);
    return {
      items: items.map((t) => ({
        id: t.id,
        type: t.type,
        amount: toCredits(t.amount),
        balanceAfter: toCredits(t.balanceAfter),
        referenceId: t.referenceId,
        description: t.description,
        createdAt: t.createdAt.toISOString(),
      })),
      nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null,
    };
  }

  private async record(tx: Tx, walletId: string, signedAmount: bigint, balanceAfter: bigint, entry: LedgerEntry) {
    await tx.walletTransaction.create({
      data: {
        id: uuidv7(),
        walletId,
        type: entry.type,
        amount: signedAmount,
        balanceAfter,
        referenceId: entry.referenceId ?? null,
        description: entry.description ?? null,
      },
    });
  }

  private assertPositive(amount: bigint) {
    if (amount <= 0n) throw new RangeError(`ledger amount must be positive, got ${amount}`);
  }
}
