import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { GameConfigurationDto, GameSummaryDto } from '@jackpot/shared';
import { Public } from '../../common/auth.decorators.js';
import { GameService } from './game.service.js';

/** Game metadata is public so the machine and paytable can render before login. */
@ApiTags('games')
@Public()
@Controller('games')
export class GamesController {
  constructor(private readonly games: GameService) {}

  @Get()
  list(): Promise<GameSummaryDto[]> {
    return this.games.list();
  }

  @Get(':gameId')
  get(@Param('gameId') gameId: string): Promise<GameSummaryDto> {
    return this.games.getSummary(gameId);
  }

  @Get(':gameId/configuration')
  configuration(@Param('gameId') gameId: string): Promise<GameConfigurationDto> {
    return this.games.getPublicConfiguration(gameId);
  }
}
