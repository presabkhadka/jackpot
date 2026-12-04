import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG } from './default-config.js';
import { cryptoRandomInt, seededRandomInt } from './rng.js';
import { simulate } from './simulation.js';

/**
 * Statistical validation: observed frequencies must fall inside confidence
 * intervals around the exact analysis.
 * - The seeded run is deterministic (never flaky) and always runs.
 * - The CSPRNG run uses the real production RNG; it is slower and, by design,
 *   fails ~0.1% per check by chance, so it runs only with STATS=1.
 */
describe('statistical simulation', () => {
  it('seeded 400k-spin simulation agrees with the exact math', () => {
    const report = simulate(DEFAULT_GAME_CONFIG, 400_000, seededRandomInt(20261204));
    const failed = report.checks.filter((c) => !c.pass);
    expect(failed).toEqual([]);
  });

  it.runIf(process.env.STATS === '1')(
    'crypto.randomInt 2M-spin simulation agrees with the exact math',
    () => {
      const report = simulate(DEFAULT_GAME_CONFIG, 2_000_000, cryptoRandomInt);
      expect(report.checks.filter((c) => !c.pass)).toEqual([]);
    },
    120_000,
  );
});
