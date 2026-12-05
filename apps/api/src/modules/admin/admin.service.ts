import { HttpStatus, Injectable } from '@nestjs/common';
import {
  analyze,
  InvalidGameConfigError,
  validateConfig,
  type GameConfig,
} from '@jackpot/game-engine';
import type {
  AdminGrantCreditsRequest,
  AdminGrantResultDto,
  AdminCreditPackDto,
  AdminGameDto,
  AdminOverviewDto,
  AdminPlayerDto,
  AdminPageQuery,
  AdminTransactionsPage,
  AdminTransactionsQuery,
  AdminPlayersQuery,
  AuditEntryDto,
  CreditPackInput,
  CreditPackPatch,
  GameAnalysisResult,
  Page,
  PublishResultDto,
} from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { WalletService } from '../wallet/wallet.service.js';
import { toCredits } from '../../common/credits.js';
import { uuidv7 } from '../../common/uuidv7.js';
import {
  isUniqueViolation,
  PrismaService,
} from '../../database/prisma.service.js';
import type { CreditPack, Prisma } from '../../generated/prisma/client.js';
import { publishGameVersion } from '../game/publish-game-version.js';

/** The cabinet UI renders exactly three reels; enumeration cost also stays small. */
const REEL_COUNT = 3;
const MAX_SYMBOLS = 16;
/** Publishing a game that pays back more than it takes is refused outright. */
const MAX_RTP = 0.99;
const TYPICAL_RTP: [number, number] = [0.85, 0.97];

/** JSON-safe snapshot for the audit log (BigInt -> number). */
const snapshot = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(
    JSON.stringify(value, (_k, v: unknown) =>
      typeof v === 'bigint' ? Number(v) : v,
    ),
  ) as Prisma.InputJsonValue;

const startOfToday = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletService,
  ) {}

  // ---------- Audit ----------

  private audit(
    adminId: string,
    action: string,
    entityType: string,
    entityId: string | null,
    before: unknown,
    after: unknown,
  ) {
    return this.prisma.adminAuditLog.create({
      data: {
        id: uuidv7(),
        adminId,
        action,
        entityType,
        entityId,
        before:
          before === undefined || before === null
            ? undefined
            : snapshot(before),
        after:
          after === undefined || after === null ? undefined : snapshot(after),
      },
    });
  }

  /**
   * Gives a player free credits: an ADMIN_ADJUSTMENT ledger row through
   * WalletService and an audit entry, in one transaction. Credits can only be
   * played, never cashed out.
   */
  async grantCredits(
    adminId: string,
    userId: string,
    body: AdminGrantCreditsRequest,
  ): Promise<AdminGrantResultDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, wallet: { select: { id: true } } },
    });
    if (!user?.wallet) {
      throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Player not found');
    }
    const walletId = user.wallet.id;
    const balance = await this.prisma.$transaction(async (tx) => {
      const credited = await this.wallets.credit(tx, walletId, {
        type: 'ADMIN_ADJUSTMENT',
        amount: BigInt(body.amount),
        description: `Admin grant: ${body.reason}`,
      });
      await tx.adminAuditLog.create({
        data: {
          id: uuidv7(),
          adminId,
          action: 'player.grant_credits',
          entityType: 'user',
          entityId: userId,
          after: snapshot({
            amount: body.amount,
            reason: body.reason,
            balance: credited.balance,
          }),
        },
      });
      return credited.balance;
    });
    return {
      userId,
      username: user.username,
      amount: body.amount,
      balance: toCredits(balance),
    };
  }

  /** Lifts a suspension (e.g. the player repaid, or the dispute was won). Credits taken back stay taken. */
  async unsuspendPlayer(adminId: string, userId: string): Promise<void> {
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { suspendedAt: true, suspendedReason: true },
    });
    if (!before) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Player not found',
      );
    }
    if (!before.suspendedAt) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { suspendedAt: null, suspendedReason: null },
      });
      await tx.adminAuditLog.create({
        data: {
          id: uuidv7(),
          adminId,
          action: 'player.unsuspend',
          entityType: 'user',
          entityId: userId,
          before: snapshot(before),
        },
      });
    });
  }

  async auditLog(query: AdminPageQuery): Promise<Page<AuditEntryDto>> {
    // Search runs in the database (case-insensitive): action, target type/id, or the admin's name.
    const contains = { contains: query.q, mode: 'insensitive' } as const;
    const where: Prisma.AdminAuditLogWhereInput = query.q
      ? {
          OR: [
            { action: contains },
            { entityType: contains },
            { entityId: contains },
            { admin: { username: contains } },
          ],
        }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.adminAuditLog.count({ where }),
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { admin: { select: { username: true } } },
      }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        admin: r.admin.username,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        before: r.before,
        after: r.after,
        createdAt: r.createdAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  // ---------- Overview ----------

  async overview(): Promise<AdminOverviewDto> {
    const today = startOfToday();
    const [
      players,
      playersToday,
      spinsToday,
      revenue,
      revenueToday,
      circulation,
      recent,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: today } } }),
      this.prisma.spin.aggregate({
        where: { createdAt: { gte: today } },
        _count: true,
        _sum: { betAmount: true, payoutAmount: true },
      }),
      this.prisma.purchase.groupBy({
        by: ['currency'],
        where: { status: 'COMPLETED' },
        _sum: { priceCents: true },
        _count: true,
      }),
      this.prisma.purchase.groupBy({
        by: ['currency'],
        where: { status: 'COMPLETED', completedAt: { gte: today } },
        _sum: { priceCents: true },
        _count: true,
      }),
      this.prisma.wallet.aggregate({ _sum: { balance: true } }),
      this.prisma.purchase.findMany({
        where: { status: 'COMPLETED' },
        orderBy: { completedAt: 'desc' },
        take: 8,
        include: { user: { select: { username: true } } },
      }),
    ]);
    const money = (rows: typeof revenue) =>
      rows.map((r) => ({
        currency: r.currency,
        amountCents: r._sum.priceCents ?? 0,
        purchases: r._count,
      }));
    return {
      players,
      playersToday,
      spinsToday: spinsToday._count,
      wageredToday: toCredits(spinsToday._sum.betAmount ?? 0n),
      paidOutToday: toCredits(spinsToday._sum.payoutAmount ?? 0n),
      revenue: money(revenue),
      revenueToday: money(revenueToday),
      creditsInCirculation: toCredits(circulation._sum.balance ?? 0n),
      recentPurchases: recent.map((p) => ({
        id: p.id,
        packId: p.packId,
        credits: toCredits(p.credits),
        priceCents: p.priceCents,
        currency: p.currency,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
        completedAt: p.completedAt?.toISOString() ?? null,
        username: p.user.username,
      })),
    };
  }

  // ---------- Credit packs ----------

  async listPacks(): Promise<AdminCreditPackDto[]> {
    const [packs, sold] = await Promise.all([
      this.prisma.creditPack.findMany({
        orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }],
      }),
      this.prisma.purchase.groupBy({
        by: ['packId'],
        where: { status: 'COMPLETED' },
        _count: true,
      }),
    ]);
    const soldBy = new Map(sold.map((s) => [s.packId, s._count]));
    return packs.map((p) => this.toAdminPack(p, soldBy.get(p.slug) ?? 0));
  }

  async createPack(
    adminId: string,
    input: CreditPackInput,
  ): Promise<AdminCreditPackDto> {
    try {
      const pack = await this.prisma.creditPack.create({
        data: { id: uuidv7(), ...input, credits: BigInt(input.credits) },
      });
      await this.audit(
        adminId,
        'pack.create',
        'credit_pack',
        pack.slug,
        null,
        pack,
      );
      return this.toAdminPack(pack, 0);
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ApiException(
          HttpStatus.CONFLICT,
          'SLUG_TAKEN',
          'A pack with this id already exists',
        );
      throw error;
    }
  }

  /** Price/credit changes apply to new orders only: pending and past purchases keep their snapshot. */
  async updatePack(
    adminId: string,
    slug: string,
    patch: CreditPackPatch,
  ): Promise<AdminCreditPackDto> {
    const before = await this.prisma.creditPack.findUnique({ where: { slug } });
    if (!before)
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Credit pack not found',
      );
    const pack = await this.prisma.creditPack.update({
      where: { slug },
      data: {
        ...patch,
        ...(patch.credits !== undefined
          ? { credits: BigInt(patch.credits) }
          : {}),
      },
    });
    await this.audit(
      adminId,
      patch.active === false ? 'pack.archive' : 'pack.update',
      'credit_pack',
      slug,
      before,
      pack,
    );
    const sold = await this.prisma.purchase.count({
      where: { packId: slug, status: 'COMPLETED' },
    });
    return this.toAdminPack(pack, sold);
  }

  private toAdminPack(p: CreditPack, sold: number): AdminCreditPackDto {
    return {
      id: p.slug,
      uuid: p.id,
      name: p.name,
      credits: toCredits(p.credits),
      priceCents: p.priceCents,
      currency: p.currency,
      badge: p.badge,
      active: p.active,
      sortOrder: p.sortOrder,
      sold,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  // ---------- Game configuration ----------

  async listGames(): Promise<AdminGameDto[]> {
    const games = await this.prisma.game.findMany({
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(games.map((g) => this.getGame(g.slug)));
  }

  async getGame(slug: string): Promise<AdminGameDto> {
    const game = await this.prisma.game.findUnique({
      where: { slug },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          include: { _count: { select: { spins: true } } },
        },
      },
    });
    if (!game)
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Game not found',
      );
    const current = game.versions.find(
      (v) => v.version === game.currentVersion,
    );
    return {
      id: game.id,
      slug: game.slug,
      name: game.name,
      status: game.status,
      currentVersion: game.currentVersion,
      config: current?.configuration ?? null,
      versions: game.versions.map((v) => ({
        version: v.version,
        rtpBasisPoints: v.rtpBasisPoints,
        createdAt: v.createdAt.toISOString(),
        spins: v._count.spins,
      })),
    };
  }

  /** Validates a draft and computes its exact maths. Never writes anything. */
  analyze(draft: unknown): GameAnalysisResult {
    let config: GameConfig;
    try {
      config = this.validateDraft(draft);
    } catch (error) {
      if (error instanceof InvalidGameConfigError) {
        return {
          valid: false,
          issues: error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        };
      }
      if (error instanceof DraftRuleError)
        return {
          valid: false,
          issues: [{ path: error.path, message: error.message }],
        };
      throw error;
    }
    const a = analyze(config);
    const warnings: string[] = [];
    if (a.rtp >= MAX_RTP)
      warnings.push(
        `RTP ${(a.rtp * 100).toFixed(2)}% is at or above the ${MAX_RTP * 100}% limit: publishing is blocked.`,
      );
    else if (a.rtp < TYPICAL_RTP[0] || a.rtp > TYPICAL_RTP[1])
      warnings.push(
        `RTP ${(a.rtp * 100).toFixed(2)}% is outside the usual ${TYPICAL_RTP[0] * 100}–${TYPICAL_RTP[1] * 100}% range.`,
      );
    if (a.hitFrequency < 0.08)
      warnings.push(
        `Only ${(a.hitFrequency * 100).toFixed(1)}% of spins win: play will feel cold.`,
      );
    const unreachable = a.rules
      .filter((r) => r.probability === 0)
      .map((r) => r.name);
    if (unreachable.length)
      warnings.push(
        `Never pays (or always shadowed by a better rule): ${unreachable.join(', ')}.`,
      );
    return {
      valid: true,
      analysis: {
        rtp: a.rtp,
        hitFrequency: a.hitFrequency,
        houseEdge: a.houseEdge,
        stdDev: a.stdDev,
        maxMultiplier: a.maxMultiplier,
        totalCombinations: a.totalCombinations.toString(),
        rules: a.rules,
        symbolProbabilities: a.symbolProbabilities,
        warnings,
      },
    };
  }

  /** Publishes a draft as a new immutable game version and makes it current for new spins. */
  async publish(
    adminId: string,
    slug: string,
    draft: unknown,
    note?: string,
  ): Promise<PublishResultDto> {
    const result = this.analyze(draft);
    if (!result.valid) {
      throw new ApiException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_GAME_CONFIG',
        'The configuration is invalid',
        result.issues,
      );
    }
    if (result.analysis.rtp >= MAX_RTP) {
      throw new ApiException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_GAME_CONFIG',
        `RTP must stay below ${MAX_RTP * 100}% (this config returns ${(result.analysis.rtp * 100).toFixed(2)}%)`,
      );
    }
    const game = await this.prisma.game.findUnique({ where: { slug } });
    if (!game)
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Game not found',
      );
    const before = { version: game.currentVersion };
    const published = await publishGameVersion(this.prisma, {
      slug,
      name: game.name,
      config: this.validateDraft(draft),
    });
    if (published.created) {
      await this.audit(adminId, 'game.publish', 'game', slug, before, {
        version: published.version,
        rtpBasisPoints: published.rtpBasisPoints,
        note: note ?? null,
      });
    }
    return {
      version: published.version,
      created: published.created,
      rtpBasisPoints: published.rtpBasisPoints,
    };
  }

  /** Re-points the game at an earlier (immutable) version. */
  async rollback(
    adminId: string,
    slug: string,
    version: number,
  ): Promise<PublishResultDto> {
    const game = await this.prisma.game.findUnique({ where: { slug } });
    if (!game)
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Game not found',
      );
    const target = await this.prisma.gameVersion.findUnique({
      where: { gameId_version: { gameId: game.id, version } },
    });
    if (!target)
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        'NOT_FOUND',
        'Version not found',
      );
    await this.prisma.game.update({
      where: { id: game.id },
      data: { currentVersion: version },
    });
    await this.audit(
      adminId,
      'game.rollback',
      'game',
      slug,
      { version: game.currentVersion },
      { version },
    );
    return { version, created: false, rtpBasisPoints: target.rtpBasisPoints };
  }

  private validateDraft(draft: unknown): GameConfig {
    const config = validateConfig(draft);
    if (config.reels.length !== REEL_COUNT)
      throw new DraftRuleError(
        'reels',
        `The cabinet has exactly ${REEL_COUNT} reels`,
      );
    if (config.symbols.length > MAX_SYMBOLS)
      throw new DraftRuleError('symbols', `At most ${MAX_SYMBOLS} symbols`);
    if (config.presentation.reelStopMs.length !== REEL_COUNT) {
      throw new DraftRuleError(
        'presentation.reelStopMs',
        `Give one stop time per reel (${REEL_COUNT})`,
      );
    }
    return config;
  }

  // ---------- Transactions ----------

  /** The whole wallet ledger, newest first: search by player name or email, filter by type. */
  async listTransactions(
    query: AdminTransactionsQuery,
  ): Promise<AdminTransactionsPage> {
    const where: Prisma.WalletTransactionWhereInput = {
      ...(query.type ? { type: query.type } : {}),
      ...(query.q
        ? {
            wallet: {
              user: {
                OR: [
                  { username: { contains: query.q, mode: 'insensitive' } },
                  { email: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            },
          }
        : {}),
    };
    const [total, rows, credited, debited] = await Promise.all([
      this.prisma.walletTransaction.count({ where }),
      this.prisma.walletTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          wallet: {
            select: { user: { select: { id: true, username: true } } },
          },
        },
      }),
      this.prisma.walletTransaction.aggregate({
        where: { AND: [where, { amount: { gt: 0 } }] },
        _sum: { amount: true },
      }),
      this.prisma.walletTransaction.aggregate({
        where: { AND: [where, { amount: { lt: 0 } }] },
        _sum: { amount: true },
      }),
    ]);
    return {
      items: rows.map((t) => ({
        id: t.id,
        type: t.type,
        amount: toCredits(t.amount),
        balanceAfter: toCredits(t.balanceAfter),
        referenceId: t.referenceId,
        description: t.description,
        createdAt: t.createdAt.toISOString(),
        userId: t.wallet.user.id,
        username: t.wallet.user.username,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
      creditsIn: toCredits(credited._sum.amount ?? 0n),
      creditsOut: toCredits(-(debited._sum.amount ?? 0n)),
    };
  }

  // ---------- Players ----------

  async listPlayers(query: AdminPlayersQuery): Promise<Page<AdminPlayerDto>> {
    // Search runs in the database (case-insensitive, name or email); pages are numbered.
    const where: Prisma.UserWhereInput = query.q
      ? {
          OR: [
            { username: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {};
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: {
          wallet: { select: { balance: true } },
          _count: {
            select: {
              spins: true,
              oauthAccounts: true,
              purchases: { where: { status: 'COMPLETED' } },
            },
          },
        },
      }),
    ]);
    // Lifetime spin totals for this page of players (one grouped query, uses the user_id index).
    const totals = await this.prisma.spin.groupBy({
      by: ['userId'],
      where: { userId: { in: items.map((u) => u.id) } },
      _sum: { betAmount: true, payoutAmount: true },
    });
    const byUser = new Map(
      totals.map((t) => [
        t.userId,
        { bet: t._sum.betAmount ?? 0n, paid: t._sum.payoutAmount ?? 0n },
      ]),
    );
    return {
      items: items.map((u) => {
        const t = byUser.get(u.id) ?? { bet: 0n, paid: 0n };
        return {
          id: u.id,
          username: u.username,
          email: u.email,
          role: u.role,
          balance: toCredits(u.wallet?.balance ?? 0n),
          spins: u._count.spins,
          wagered: toCredits(t.bet),
          won: toCredits(t.paid),
          net: toCredits(t.paid - t.bet),
          purchases: u._count.purchases,
          google: u._count.oauthAccounts > 0,
          suspendedAt: u.suspendedAt?.toISOString() ?? null,
          suspendedReason: u.suspendedReason,
          createdAt: u.createdAt.toISOString(),
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
      pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }
}

class DraftRuleError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message);
  }
}
