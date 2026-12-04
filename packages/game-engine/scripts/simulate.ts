// Monte-Carlo validation of a game config against its exact math, using the
// production CSPRNG. Exits non-zero if any check is outside its 99.9% interval.
// Usage: pnpm simulate [--spins N] [path/to/config.json]
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { simulate, validateConfig, cryptoRandomInt, DEFAULT_GAME_CONFIG } from '../dist/index.js';

const { values, positionals } = parseArgs({
  options: { spins: { type: 'string', default: '2000000' } },
  allowPositionals: true,
});
const spins = Number(values.spins);
const file = positionals[0];
const config = validateConfig(file ? JSON.parse(readFileSync(file, 'utf8')) : DEFAULT_GAME_CONFIG);

const started = performance.now();
const report = simulate(config, spins, cryptoRandomInt);
const secs = ((performance.now() - started) / 1000).toFixed(1);

const pct = (x: number) => `${(x * 100).toFixed(4)}%`;
console.log(`Simulated ${spins.toLocaleString()} spins in ${secs}s (z=${report.z})\n`);
console.table(
  report.checks.map((c) => ({
    check: c.name,
    expected: pct(c.expected),
    observed: pct(c.observed),
    '± tolerance': pct(c.tolerance),
    result: c.pass ? 'ok' : 'FAIL',
  })),
);
console.log(`\nExact RTP ${pct(report.analysis.rtp)} | observed ${pct(report.observedRtp)}`);
console.log(report.pass ? 'PASS' : 'FAIL');
process.exit(report.pass ? 0 : 1);
