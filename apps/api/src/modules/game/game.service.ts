import { HttpStatus, Injectable } from '@nestjs/common';
import { validateConfig, type GameConfig } from '@jackpot/game-engine';
import type { GameConfigurationDto, GameSummaryDto } from '@jackpot/shared';
import { z } from 'zod';
import { ApiException } from '../../common/api-exception.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Game } from '../../generated/prisma/client.js';

export interface PlayableGame {
  game: Game;
  versionId: string;
  version: number;
  config: GameConfig;
  rtpBasisPoints: number;
}

const isUuid = (s: string) => z.uuid().safeParse(s).success;

@Injectable()
export class GameService {
  /** GameVersions are immutable, so a parsed config can be cached forever by version id. */
  private readonly configCache = new Map<string, { config: GameConfig; version: number; rtpBasisPoints: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<GameSummaryDto[]> {
    const games = await this.prisma.game.findMany({ where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
    return games.map(toSummary);
  }

  /** Accepts the game's UUID or its slug (e.g. "classic-fruits"). */
  async findGame(idOrSlug: string): Promise<Game> {
    const game = await this.prisma.game.findUnique({
      where: isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug.slice(0, 64) },
    });
    if (!game) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Game not found');
    return game;
  }

  async getSummary(idOrSlug: string): Promise<GameSummaryDto> {
    return toSummary(await this.findGame(idOrSlug));
  }

  /** The active game and the config version new spins must be played on. */
  async getPlayable(idOrSlug: string): Promise<PlayableGame> {
    const game = await this.findGame(idOrSlug);
    if (game.status !== 'ACTIVE') {
      throw new ApiException(HttpStatus.CONFLICT, 'GAME_INACTIVE', 'This game is not currently available');
    }
    const row = await this.prisma.gameVersion.findUniqueOrThrow({
      where: { gameId_version: { gameId: game.id, version: game.currentVersion } },
      select: { id: true },
    });
    const v = await this.getVersion(row.id);
    return { game, versionId: row.id, ...v };
  }

  async getVersion(versionId: string) {
    const cached = this.configCache.get(versionId);
    if (cached) return cached;
    const row = await this.prisma.gameVersion.findUniqueOrThrow({ where: { id: versionId } });
    // Re-validate on load: a corrupt config must fail loudly, never play.
    const entry = { config: validateConfig(row.configuration), version: row.version, rtpBasisPoints: row.rtpBasisPoints };
    this.configCache.set(versionId, entry);
    return entry;
  }

  async getPublicConfiguration(idOrSlug: string): Promise<GameConfigurationDto> {
    const { game, version, config, rtpBasisPoints } = await this.getPlayable(idOrSlug);
    return {
      gameId: game.id,
      version,
      reelCount: config.reels.length,
      symbols: config.symbols,
      bets: config.bets,
      paytable: config.paytable,
      presentation: config.presentation,
      rtpBasisPoints,
    };
  }
}

function toSummary(game: Game): GameSummaryDto {
  return { id: game.id, slug: game.slug, name: game.name, status: game.status, version: game.currentVersion };
}
