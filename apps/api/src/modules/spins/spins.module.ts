import { Module } from '@nestjs/common';
import { GameModule } from '../game/game.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { SpinsController } from './spins.controller.js';
import { SpinsService, spinRngProvider } from './spins.service.js';

@Module({
  imports: [GameModule, WalletModule],
  controllers: [SpinsController],
  providers: [SpinsService, spinRngProvider],
  exports: [SpinsService],
})
export class SpinsModule {}
