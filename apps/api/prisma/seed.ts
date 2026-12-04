// Publishes the default game. Safe to re-run: an unchanged config is a no-op,
// a changed config becomes a new immutable version.
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { DEFAULT_GAME_CONFIG } from '@jackpot/game-engine';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { publishGameVersion } from '../src/modules/game/publish-game-version.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

try {
  const result = await publishGameVersion(prisma, {
    slug: 'classic-fruits',
    name: 'Classic Fruits',
    config: DEFAULT_GAME_CONFIG,
  });
  console.log(
    `classic-fruits v${result.version} ${result.created ? 'published' : 'already current'} ` +
      `(id ${result.gameId}, RTP ${(result.rtpBasisPoints / 100).toFixed(2)}%)`,
  );
} finally {
  await prisma.$disconnect();
}
