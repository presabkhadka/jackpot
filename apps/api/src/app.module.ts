import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { UserThrottlerGuard } from './common/throttler.guard.js';
import { validateEnv } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { SessionGuard } from './modules/auth/session.guard.js';
import { GameModule } from './modules/game/game.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { PlayersModule } from './modules/players/players.module.js';
import { SpinsModule } from './modules/spins/spins.module.js';
import { WalletModule } from './modules/wallet/wallet.module.js';
import { RedisThrottlerStorage } from './redis/redis-throttler.storage.js';
import { RedisModule } from './redis/redis.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv, cache: true }),
    DatabaseModule,
    RedisModule,
    ThrottlerModule.forRootAsync({
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ name: 'default', limit: 120, ttl: 60_000 }],
        storage,
      }),
    }),
    AuthModule,
    WalletModule,
    GameModule,
    SpinsModule,
    PlayersModule,
    PaymentsModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    // Guard order matters: authenticate first so throttling can key on the user.
    { provide: APP_GUARD, useExisting: SessionGuard },
    { provide: APP_GUARD, useClass: UserThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
