// Prints the exact math of a game config (default: the built-in default config).
// Usage: pnpm analyze [path/to/config.json]
import { readFileSync } from 'node:fs';
import { analyze, validateConfig, DEFAULT_GAME_CONFIG } from '../dist/index.js';

const file = process.argv[2];
const config = validateConfig(file ? JSON.parse(readFileSync(file, 'utf8')) : DEFAULT_GAME_CONFIG);
const a = analyze(config);

const pct = (x: number, d = 3) => `${(x * 100).toFixed(d)}%`;
console.log(`Combinations: ${a.totalCombinations}`);
console.log(`RTP:          ${pct(a.rtp)}`);
console.log(`House edge:   ${pct(a.houseEdge)}`);
console.log(`Hit freq:     ${pct(a.hitFrequency)} (1 in ${(1 / a.hitFrequency).toFixed(2)})`);
console.log(`Std dev:      ${a.stdDev.toFixed(3)} x bet`);
console.log(`Max win:      ${a.maxMultiplier}x\n`);
console.table(
  a.rules.map((r) => ({
    rule: r.ruleId,
    multiplier: `${r.multiplier}x`,
    probability: pct(r.probability, 4),
    '1 in': r.oneIn,
    'RTP share': pct(r.rtpContribution),
  })),
);
