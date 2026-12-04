import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { PlayerStatsDto, UserDto } from '@jackpot/shared';
import { CurrentUserId } from '../../common/auth.decorators.js';
import { PlayersService } from './players.service.js';

@ApiTags('player')
@ApiCookieAuth('jackpot_session')
@Controller('player')
export class PlayersController {
  constructor(private readonly players: PlayersService) {}

  @Get('me')
  me(@CurrentUserId() userId: string): Promise<UserDto & { balance: number }> {
    return this.players.me(userId);
  }

  @Get('stats')
  stats(@CurrentUserId() userId: string): Promise<PlayerStatsDto> {
    return this.players.stats(userId);
  }
}
