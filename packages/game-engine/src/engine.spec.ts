import { describe, expect, it } from 'vitest';
import { validateConfig, type GameConfig } from './config.js';
import { calculatePayout, evaluate, pickSymbol, playSpin, spinReels } from './engine.js';
import { DEFAULT_GAME_CONFIG } from './default-config.js';
import { scriptedRng } from './test-helpers.js';

const reel = { weights: { A: 1, B: 3, C: 0, D: 6 } }; // total 10; C never lands

describe('pickSymbol (weighted selection)', () => {
  it.each([
    [0, 'A'],
    [1, 'B'],
    [3, 'B'],
    [4, 'D'],
    [9, 'D'],
  ])('r=%i lands on %s', (r, expected) => {
    expect(pickSymbol(reel, scriptedRng([r]))).toBe(expected);
  });

  it('asks the rng for exactly the total weight', () => {
    let asked = -1;
    pickSymbol(reel, (max) => ((asked = max), 0));
    expect(asked).toBe(10);
  });

  it('never selects a zero-weight symbol', () => {
    for (let r = 0; r < 10; r++) expect(pickSymbol(reel, scriptedRng([r]))).not.toBe('C');
  });

  it.each([-1, 10, 1.5, Number.NaN])('rejects an out-of-range rng value %s', (bad) => {
    expect(() => pickSymbol(reel, () => bad)).toThrow(RangeError);
  });
});

const cfg: GameConfig = validateConfig({
  symbols: [
    { id: 'CHERRY', name: 'Cherry' },
    { id: 'BELL', name: 'Bell' },
    { id: 'SEVEN', name: 'Seven' },
  ],
  reels: [
    { weights: { CHERRY: 1, BELL: 1, SEVEN: 1 } },
    { weights: { CHERRY: 1, BELL: 1, SEVEN: 1 } },
    { weights: { CHERRY: 1, BELL: 1, SEVEN: 1 } },
  ],
  bets: [1, 10],
  paytable: [
    { id: 'C1', name: 'cherry', pattern: ['CHERRY', 'ANY', 'ANY'], multiplier: 2, tier: 'SMALL' },
    { id: 'C3', name: '3 cherry', pattern: ['CHERRY', 'CHERRY', 'CHERRY'], multiplier: 5, tier: 'MEDIUM' },
    { id: 'S3', name: '3 seven', pattern: ['SEVEN', 'SEVEN', 'SEVEN'], multiplier: 50, tier: 'JACKPOT' },
  ],
  presentation: { reelStopMs: [100, 200, 300] },
});

describe('evaluate', () => {
  it('detects a three-of-a-kind', () => {
    expect(evaluate(cfg, ['SEVEN', 'SEVEN', 'SEVEN'])).toMatchObject({ isWinner: true, multiplier: 50 });
  });

  it('matches wildcard patterns', () => {
    expect(evaluate(cfg, ['CHERRY', 'BELL', 'SEVEN']).rule?.id).toBe('C1');
  });

  it('pays only the highest matching rule (no stacking)', () => {
    const e = evaluate(cfg, ['CHERRY', 'CHERRY', 'CHERRY']);
    expect(e.rule?.id).toBe('C3');
    expect(e.multiplier).toBe(5);
  });

  it('is position-sensitive', () => {
    expect(evaluate(cfg, ['BELL', 'CHERRY', 'CHERRY'])).toEqual({ isWinner: false, multiplier: 0, rule: null });
  });

  it('reports a loss for a mixed line', () => {
    expect(evaluate(cfg, ['BELL', 'SEVEN', 'BELL']).isWinner).toBe(false);
  });

  it('works on every default-config rule pattern', () => {
    for (const rule of DEFAULT_GAME_CONFIG.paytable) {
      const reels = rule.pattern.map((p) => (p === 'ANY' ? 'GRAPE' : p));
      // A concrete line built from the pattern must pay at least that rule.
      expect(evaluate(DEFAULT_GAME_CONFIG, reels).multiplier).toBeGreaterThanOrEqual(rule.multiplier);
    }
  });
});

describe('calculatePayout', () => {
  it('multiplies bet by multiplier (spec example: 10 x 5 = 50)', () => {
    expect(calculatePayout(10, 5)).toBe(50);
  });
  it('pays zero on a loss', () => {
    expect(calculatePayout(10, 0)).toBe(0);
  });
  it.each([
    [0, 1],
    [-5, 1],
    [1.5, 2],
    [10, -1],
    [10, 0.5],
  ])('rejects bet=%s multiplier=%s', (bet, m) => {
    expect(() => calculatePayout(bet, m)).toThrow(RangeError);
  });
  it('rejects overflow beyond safe integers', () => {
    expect(() => calculatePayout(Number.MAX_SAFE_INTEGER, 2)).toThrow(RangeError);
  });
});

describe('spinReels / playSpin', () => {
  it('draws one symbol per reel in reel order', () => {
    expect(spinReels(cfg, scriptedRng([2, 2, 2]))).toEqual(['SEVEN', 'SEVEN', 'SEVEN']);
  });

  it('walks weights in canonical (sorted) order regardless of key order', () => {
    // JSONB storage reorders keys; the same rng value must still map to the same symbol.
    const reordered = { weights: { D: 6, A: 1, C: 0, B: 3 } };
    for (let r = 0; r < 10; r++) expect(pickSymbol(reordered, scriptedRng([r]))).toBe(pickSymbol(reel, scriptedRng([r])));
  });

  it('returns the full outcome', () => {
    // Canonical order is BELL, CHERRY, SEVEN, so index 1 = CHERRY.
    expect(playSpin(cfg, 10, scriptedRng([1, 1, 1]))).toEqual({
      reels: ['CHERRY', 'CHERRY', 'CHERRY'],
      bet: 10,
      payout: 50,
      isWinner: true,
      multiplier: 5,
      rule: cfg.paytable[1],
    });
  });

  it('rejects bets that are not configured', () => {
    expect(() => playSpin(cfg, 7, scriptedRng([0, 0, 0]))).toThrow(/not one of/);
  });
});
