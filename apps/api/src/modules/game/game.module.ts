import { Module } from '@nestjs/common';
import { GameService } from './game.service.js';
import { GamesController } from './games.controller.js';

@Module({
  controllers: [GamesController],
  providers: [GameService],
  exports: [GameService],
})
export class GameModule {}
