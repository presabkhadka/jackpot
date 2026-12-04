import { HttpStatus, Injectable } from '@nestjs/common';
import type { PlayerStatsDto, UserDto } from '@jackpot/shared';
import { ApiException } from '../../common/api-exception.js';
import { toCredits } from '../../common/credits.js';
import { PrismaService } from '../../database/prisma.service.js';
import { toUserDto } from '../auth/auth.service.js';

@Injectable()
export class PlayersService {
  constructor(private readonly prisma: PrismaService) {}

  async me(userId: string): Promise<UserDto & { balance: number }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { wallet: true } });
    if (!user) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Player not found');
    return { ...toUserDto(user), balance: toCredits(user.wallet?.balance ?? 0n) };
  }

  async stats(userId: string): Promise<PlayerStatsDto> {
    const [wallet, totals, wins] = await Promise.all([
      this.prisma.wallet.findUnique({ where: { userId }, select: { balance: true } }),
      this.prisma.spin.aggregate({
        where: { userId },
        _count: { _all: true },
        _sum: { betAmount: true, payoutAmount: true },
        _max: { payoutAmount: true },
      }),
      this.prisma.spin.count({ where: { userId, payoutAmount: { gt: 0 } } }),
    ]);
    const wagered = totals._sum.betAmount ?? 0n;
    const rewards = totals._sum.payoutAmount ?? 0n;
    return {
      balance: toCredits(wallet?.balance ?? 0n),
      totalSpins: totals._count._all,
      totalWins: wins,
      totalWagered: toCredits(wagered),
      totalRewards: toCredits(rewards),
      biggestWin: toCredits(totals._max.payoutAmount ?? 0n),
      personalReturn: wagered > 0n ? Number(rewards) / Number(wagered) : null,
    };
  }
}
