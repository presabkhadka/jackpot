import { describe, expect, it } from 'vitest';
import { analyze } from './analysis.js';
import { validateConfig } from './config.js';
import { DEFAULT_GAME_CONFIG } from './default-config.js';

const tiny = validateConfig({
  symbols: [
    { id: 'A', name: 'A' },
    { id: 'B', name: 'B' },
  ],
  reels: [{ weights: { A: 1, B: 3 } }, { weights: { A: 1, B: 1 } }],
  bets: [1],
  paytable: [
    { id: 'AA', name: 'AA', pattern: ['A', 'A'], multiplier: 10, tier: 'BIG' },
    { id: 'A_', name: 'A*', pattern: ['A', 'ANY'], multiplier: 2, tier: 'SMALL' },
  ],
  presentation: { reelStopMs: [1, 2] },
});

describe('analyze (exact enumeration)', () => {
  // Hand computation: P(A on reel1)=1/4, P(A on reel2)=1/2.
  //   AA pays 10 with p = 1/8; A then B pays 2 with p = 1/8 (AA takes priority).
  //   RTP = 10/8 + 2/8 = 1.5, hit = 1/4, E[m^2] = 100/8 + 4/8 = 13 -> sd = sqrt(13 - 2.25)
  const a = analyze(tiny);

  it('counts combinations as the product of reel weights', () => {
    expect(a.totalCombinations).toBe(8n);
  });
  it('computes per-rule probabilities with best-rule-wins', () => {
    expect(a.rules.find((r) => r.ruleId === 'AA')!.probability).toBeCloseTo(1 / 8, 12);
    expect(a.rules.find((r) => r.ruleId === 'A_')!.probability).toBeCloseTo(1 / 8, 12);
  });
  it('computes RTP, house edge, hit frequency and std dev', () => {
    expect(a.rtp).toBeCloseTo(1.5, 12);
    expect(a.houseEdge).toBeCloseTo(-0.5, 12);
    expect(a.hitFrequency).toBeCloseTo(0.25, 12);
    expect(a.stdDev).toBeCloseTo(Math.sqrt(10.75), 12);
  });
  it('reports symbol probabilities per reel', () => {
    expect(a.symbolProbabilities[0]).toEqual({ A: 0.25, B: 0.75 });
  });
});

describe('default config game math (release gate)', () => {
  const a = analyze(DEFAULT_GAME_CONFIG);

  it('has an RTP below 100% (house edge exists) and above 90%', () => {
    expect(a.rtp).toBeGreaterThan(0.9);
    expect(a.rtp).toBeLessThan(0.97);
  });
  it('wins often enough to feel like an arcade machine (>= 1 in 6)', () => {
    expect(a.hitFrequency).toBeGreaterThan(1 / 6);
  });
  it('every paytable rule is reachable', () => {
    for (const r of a.rules) expect(r.probability, r.ruleId).toBeGreaterThan(0);
  });
  it('rule probabilities sum to the hit frequency', () => {
    expect(a.rules.reduce((s, r) => s + r.probability, 0)).toBeCloseTo(a.hitFrequency, 12);
  });
  it('matches the documented figures (update docs/GAME_RULES.md if this changes)', () => {
    expect(a.rtp).toBeCloseTo(0.9423, 6);
    expect(a.hitFrequency).toBeCloseTo(0.201728, 6);
  });
});
