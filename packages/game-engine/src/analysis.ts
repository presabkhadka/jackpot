import type { GameConfig } from './config.js';
import { evaluate, reelEntries, totalWeight } from './engine.js';

export interface RuleStats {
  ruleId: string;
  name: string;
  multiplier: number;
  /** Exact probability that this rule is the paying rule on a spin. */
  probability: number;
  /** Contribution to RTP = probability x multiplier. */
  rtpContribution: number;
  /** "1 in N" spins, rounded. */
  oneIn: number;
}

export interface GameAnalysis {
  /** Number of equally weighted reel-stop combinations (product of reel weights). */
  totalCombinations: bigint;
  symbolProbabilities: Array<Record<string, number>>;
  rules: RuleStats[];
  /** P(any win). */
  hitFrequency: number;
  /** Expected payout per unit bet (Return To Player). */
  rtp: number;
  houseEdge: number;
  /** Std deviation of payout per unit bet; used for simulation confidence intervals. */
  stdDev: number;
  maxMultiplier: number;
}

/**
 * Exact analysis by full enumeration of every symbol combination, weighted by
 * the product of per-reel weights. All counting is done in BigInt; only the
 * final ratios are converted to floating point for reporting.
 */
export function analyze(config: GameConfig): GameAnalysis {
  const reels = config.reels.map(reelEntries);
  const totals = config.reels.map((r) => BigInt(totalWeight(r)));
  const totalCombinations = totals.reduce((a, b) => a * b, 1n);

  const ruleWeight = new Map<string, bigint>(config.paytable.map((r) => [r.id, 0n]));
  let winWeight = 0n;
  let payoutSum = 0n; // sum(weight * multiplier)
  let payoutSqSum = 0n; // sum(weight * multiplier^2)

  const combo: string[] = new Array(reels.length);
  const walk = (reelIdx: number, weight: bigint): void => {
    if (reelIdx === reels.length) {
      const { rule, multiplier } = evaluate(config, combo);
      if (rule) {
        ruleWeight.set(rule.id, (ruleWeight.get(rule.id) ?? 0n) + weight);
        winWeight += weight;
        const m = BigInt(multiplier);
        payoutSum += weight * m;
        payoutSqSum += weight * m * m;
      }
      return;
    }
    for (const [symbol, w] of reels[reelIdx]!) {
      combo[reelIdx] = symbol;
      walk(reelIdx + 1, weight * BigInt(w));
    }
  };
  walk(0, 1n);

  const ratio = (num: bigint): number => Number((num * 10n ** 15n) / totalCombinations) / 1e15;

  const rtp = ratio(payoutSum);
  const ex2 = ratio(payoutSqSum);
  const rules: RuleStats[] = config.paytable.map((rule) => {
    const probability = ratio(ruleWeight.get(rule.id) ?? 0n);
    return {
      ruleId: rule.id,
      name: rule.name,
      multiplier: rule.multiplier,
      probability,
      rtpContribution: probability * rule.multiplier,
      oneIn: probability > 0 ? Math.round(1 / probability) : Infinity,
    };
  });

  return {
    totalCombinations,
    symbolProbabilities: config.reels.map((reel) => {
      const total = totalWeight(reel);
      return Object.fromEntries(Object.entries(reel.weights).map(([s, w]) => [s, w / total]));
    }),
    rules,
    hitFrequency: ratio(winWeight),
    rtp,
    houseEdge: 1 - rtp,
    stdDev: Math.sqrt(Math.max(0, ex2 - rtp * rtp)),
    maxMultiplier: Math.max(...config.paytable.map((r) => r.multiplier)),
  };
}
