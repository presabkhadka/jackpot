import { analyze, validateConfig, type GameConfig } from '@jackpot/game-engine';
import type { PrismaClient } from '../../generated/prisma/client.js';

function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

export interface PublishResult {
  gameId: string;
  version: number;
  created: boolean;
  rtpBasisPoints: number;
}

/**
 * Publishes a game configuration as a new immutable GameVersion and makes it
 * current. Validates it and computes its exact RTP first. Publishing a config
 * identical to the current version is a no-op, so this is safe to re-run.
 * (Used by the seed; a future admin endpoint should go through this too.)
 */
export async function publishGameVersion(
  prisma: PrismaClient,
  input: { slug: string; name: string; config: unknown },
): Promise<PublishResult> {
  const config: GameConfig = validateConfig(input.config);
  const rtpBasisPoints = Math.round(analyze(config).rtp * 10_000);

  return prisma.$transaction(async (tx) => {
    // Lock the game row (if it exists) so concurrent publishes get distinct version numbers.
    await tx.$executeRaw`SELECT 1 FROM "games" WHERE "slug" = ${input.slug} FOR UPDATE`;
    const game = await tx.game.findUnique({
      where: { slug: input.slug },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    });
    const latest = game?.versions[0];

    if (game && latest && canonical(latest.configuration) === canonical(config)) {
      if (game.currentVersion !== latest.version || game.name !== input.name) {
        await tx.game.update({ where: { id: game.id }, data: { currentVersion: latest.version, name: input.name } });
      }
      return { gameId: game.id, version: latest.version, created: false, rtpBasisPoints: latest.rtpBasisPoints };
    }

    const version = (latest?.version ?? 0) + 1;
    const gameId =
      game?.id ?? (await tx.game.create({ data: { slug: input.slug, name: input.name, currentVersion: version } })).id;
    await tx.gameVersion.create({ data: { gameId, version, configuration: config, rtpBasisPoints } });
    await tx.game.update({ where: { id: gameId }, data: { currentVersion: version, name: input.name } });
    return { gameId, version, created: true, rtpBasisPoints };
  });
}
