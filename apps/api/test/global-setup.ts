import { execSync } from 'node:child_process';
import { config } from 'dotenv';

/** Applies all migrations to the test database once per run. */
export default function setup() {
  config({ quiet: true });
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://jackpot:jackpot@localhost:5434/jackpot_test';
  execSync('pnpm exec prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
