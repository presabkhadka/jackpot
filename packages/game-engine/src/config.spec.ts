import { describe, expect, it } from 'vitest';
import { InvalidGameConfigError, validateConfig } from './config.js';
import { DEFAULT_GAME_CONFIG } from './default-config.js';

const clone = () => structuredClone(DEFAULT_GAME_CONFIG) as any;

describe('validateConfig', () => {
  it('accepts the default config', () => {
    expect(() => validateConfig(DEFAULT_GAME_CONFIG)).not.toThrow();
  });

  const cases: Array<[string, (c: any) => void, RegExp]> = [
    ['unknown symbol in reel weights', (c) => (c.reels[0].weights.BANANA = 3), /unknown symbol "BANANA"/],
    ['unknown symbol in a pattern', (c) => (c.paytable[0].pattern[1] = 'KIWI'), /unknown symbol "KIWI"/],
    ['pattern length != reel count', (c) => c.paytable[0].pattern.push('ANY'), /3 reels/],
    ['all-wildcard pattern', (c) => (c.paytable[0].pattern = ['ANY', 'ANY', 'ANY']), /all wildcards/],
    ['fractional weight', (c) => (c.reels[1].weights.CHERRY = 1.5), /int/i],
    ['negative weight', (c) => (c.reels[1].weights.CHERRY = -1), />=0|too small/i],
    ['zero-total reel', (c) => (c.reels[2].weights = { CHERRY: 0 }), /positive total weight/],
    ['fractional multiplier', (c) => (c.paytable[0].multiplier = 2.5), /int/i],
    ['zero multiplier', (c) => (c.paytable[0].multiplier = 0), />0|too small/i],
    ['duplicate symbol', (c) => c.symbols.push({ id: 'CHERRY', name: 'dup' }), /duplicate symbol/],
    ['duplicate rule id', (c) => c.paytable.push({ ...c.paytable[0] }), /duplicate rule/],
    ['duplicate bets', (c) => (c.bets = [5, 5]), /unique/],
    ['reserved ANY symbol', (c) => (c.symbols[0].id = 'ANY'), /reserved/],
    ['missing reel stop time', (c) => c.presentation.reelStopMs.pop(), /one stop time per reel/],
    ['payout overflow', (c) => (c.bets = [Number.MAX_SAFE_INTEGER]), /overflows/],
  ];

  it.each(cases)('rejects %s', (_name, mutate, message) => {
    const c = clone();
    mutate(c);
    expect(() => validateConfig(c)).toThrow(InvalidGameConfigError);
    expect(() => validateConfig(c)).toThrow(message);
  });

  it('rejects non-objects', () => {
    expect(() => validateConfig(null)).toThrow(InvalidGameConfigError);
    expect(() => validateConfig('{}')).toThrow(InvalidGameConfigError);
  });
});
