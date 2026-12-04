import { Controller, Get, HttpStatus, Inject } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiTags } from '@nestjs/swagger';
import type { Redis } from 'ioredis';
import { ApiException } from '../../common/api-exception.js';
import { Public } from '../../common/auth.decorators.js';
import { PrismaService } from '../../database/prisma.service.js';
import { REDIS } from '../../redis/redis.module.js';

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get()
  async check() {
    const [db, cache] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'up' as const, () => 'down' as const),
      this.redis.ping().then(() => 'up' as const, () => 'down' as const),
    ]);
    if (db === 'down' || cache === 'down') {
      throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, 'INTERNAL_ERROR', 'Dependency unavailable', { db, cache });
    }
    return { status: 'ok', db, cache };
  }
}
