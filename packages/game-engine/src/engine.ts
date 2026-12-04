import { ANY, type GameConfig, type PayRule, type ReelDef } from './config.js';

/**
 * Returns a uniformly distributed integer in [0, maxExclusive).
 * Production must pass a CSPRNG (see `cryptoRandomInt`); tests may inject scripted values.
 */
export type RandomInt = (maxExclusive: number) => number;

export interface Evaluation {
  isWinner: boolean;
  multiplier: number;
  rule: PayRule | null;
}

export interface SpinOutcome extends Evaluation {
  reels: string[];
  bet: number;
  payout: number;
}

/**
 * Weighted entries in a canonical order (sorted by symbol id), skipping zero
 * weights. Object key order is NOT reliable: Postgres JSONB reorders keys, so
 * the walk order must never depend on how the config was stored.
 */
export function reelEntries(reel: ReelDef): Array<[string, number]> {
  return Object.entries(reel.weights)
    .filter(([, w]) => w > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function totalWeight(reel: ReelDef): number {
  return reelEntries(reel).reduce((sum, [, w]) => sum + w, 0);
}

/** Weighted selection: draw r in [0, total) and walk the cumulative weights. */
export function pickSymbol(reel: ReelDef, rng: RandomInt): string {
  const entries = reelEntries(reel);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  const r = rng(total);
  if (!Number.isInteger(r) || r < 0 || r >= total) {
    throw new RangeError(`rng returned ${r}, expected an integer in [0, ${total})`);
  }
  let acc = 0;
  for (const [symbol, weight] of entries) {
    acc += weight;
    if (r < acc) return symbol;
  }
  // Unreachable when r < total.
  throw new Error('weighted selection fell through');
}

export function spinReels(config: GameConfig, rng: RandomInt): string[] {
  return config.reels.map((reel) => pickSymbol(reel, rng));
}

export function matches(rule: PayRule, reels: readonly string[]): boolean {
  return rule.pattern.length === reels.length && rule.pattern.every((p, i) => p === ANY || p === reels[i]);
}

/** Only the single highest-paying matching rule pays; wins never stack. */
export function evaluate(config: GameConfig, reels: readonly string[]): Evaluation {
  let best: PayRule | null = null;
  for (const rule of config.paytable) {
    if (matches(rule, reels) && (best === null || rule.multiplier > best.multiplier)) {
      best = rule;
    }
  }
  return best ? { isWinner: true, multiplier: best.multiplier, rule: best } : { isWinner: false, multiplier: 0, rule: null };
}

export function calculatePayout(bet: number, multiplier: number): number {
  if (!Number.isSafeInteger(bet) || bet <= 0) throw new RangeError(`invalid bet ${bet}`);
  if (!Number.isSafeInteger(multiplier) || multiplier < 0) throw new RangeError(`invalid multiplier ${multiplier}`);
  const payout = bet * multiplier;
  if (!Number.isSafeInteger(payout)) throw new RangeError('payout overflows a safe integer');
  return payout;
}

export function isAllowedBet(config: GameConfig, bet: number): boolean {
  return config.bets.includes(bet);
}

/** Full spin: generate reels, evaluate, compute payout. No I/O, no balance handling. */
export function playSpin(config: GameConfig, bet: number, rng: RandomInt): SpinOutcome {
  if (!isAllowedBet(config, bet)) throw new RangeError(`bet ${bet} is not one of ${config.bets.join(', ')}`);
  const reels = spinReels(config, rng);
  const evaluation = evaluate(config, reels);
  return { ...evaluation, reels, bet, payout: calculatePayout(bet, evaluation.multiplier) };
}
