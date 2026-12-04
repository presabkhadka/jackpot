import type { GameConfig } from './config.js';
import { analyze, type GameAnalysis } from './analysis.js';
import { evaluate, spinReels, type RandomInt } from './engine.js';

export interface Check {
  name: string;
  expected: number;
  observed: number;
  /** Half-width of the confidence interval around `expected`. */
  tolerance: number;
  pass: boolean;
}

export interface SimulationReport {
  spins: number;
  z: number;
  observedRtp: number;
  observedHitFrequency: number;
  checks: Check[];
  pass: boolean;
  analysis: GameAnalysis;
}

/**
 * Monte-Carlo simulation of `spins` unit bets, compared against the exact
 * analysis. Every check uses a normal-approximation confidence interval
 * (z = 3.29 is ~99.9% two-sided), so a correct engine fails roughly 1 in 1000
 * checks by chance. Use enough spins that rare rules have np >= ~10.
 */
export function simulate(config: GameConfig, spins: number, rng: RandomInt, z = 3.29): SimulationReport {
  const analysis = analyze(config);
  const symbolCounts = config.reels.map(() => new Map<string, number>());
  const ruleCounts = new Map<string, number>();
  let wins = 0;
  let payout = 0;

  for (let i = 0; i < spins; i++) {
    const reels = spinReels(config, rng);
    reels.forEach((s, r) => symbolCounts[r]!.set(s, (symbolCounts[r]!.get(s) ?? 0) + 1));
    const { rule, multiplier } = evaluate(config, reels);
    if (rule) {
      wins++;
      payout += multiplier;
      ruleCounts.set(rule.id, (ruleCounts.get(rule.id) ?? 0) + 1);
    }
  }

  const proportionCheck = (name: string, p: number, count: number): Check => {
    const observed = count / spins;
    const tolerance = z * Math.sqrt((p * (1 - p)) / spins);
    return { name, expected: p, observed, tolerance, pass: Math.abs(observed - p) <= tolerance };
  };

  const checks: Check[] = [];
  analysis.symbolProbabilities.forEach((probs, r) => {
    for (const [symbol, p] of Object.entries(probs)) {
      checks.push(proportionCheck(`reel ${r + 1} ${symbol}`, p, symbolCounts[r]!.get(symbol) ?? 0));
    }
  });
  for (const rule of analysis.rules) {
    if (rule.probability > 0) checks.push(proportionCheck(`rule ${rule.ruleId}`, rule.probability, ruleCounts.get(rule.ruleId) ?? 0));
  }
  checks.push(proportionCheck('hit frequency', analysis.hitFrequency, wins));

  const observedRtp = payout / spins;
  const rtpTolerance = (z * analysis.stdDev) / Math.sqrt(spins);
  checks.push({
    name: 'RTP',
    expected: analysis.rtp,
    observed: observedRtp,
    tolerance: rtpTolerance,
    pass: Math.abs(observedRtp - analysis.rtp) <= rtpTolerance,
  });

  return {
    spins,
    z,
    observedRtp,
    observedHitFrequency: wins / spins,
    checks,
    pass: checks.every((c) => c.pass),
    analysis,
  };
}
