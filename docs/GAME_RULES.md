# Game rules: Classic Fruits (v1)

Source of truth: `packages/game-engine/src/default-config.ts`, published to the
`game_versions` table by `pnpm db:seed`. Credits are virtual and have no cash value.

## How a spin works

1. The player picks a bet from the allowed list: **1, 5, 10, 25, 50, 100** credits.
2. The server deducts the bet, then draws one symbol per reel using `crypto.randomInt`
   (weighted, see below). The browser never decides anything.
3. The line of 3 symbols is checked against the paytable. **Only the single
   highest-paying matching rule pays.** Wins never stack.
4. Payout = `bet × multiplier`, credited in the same database transaction.
   The multiplier is the **total** return, so a 5x win on a 10-credit bet pays 50 (net +40).

## Paytable

Patterns are read left to right; `ANY` matches any symbol.

| Rule           | Line                         | Pays  | Probability | ≈ 1 in |
| -------------- | ---------------------------- | ----: | ----------: | -----: |
| `CHERRY_1`     | Cherry · any · any           |    2x |    15.1200% |      7 |
| `CHERRY_2`     | Cherry · Cherry · any        |    5x |     2.4768% |     40 |
| `CHERRY_3`     | Cherry · Cherry · Cherry     |   10x |     0.4032% |    248 |
| `APPLE_3`      | Apple ×3                     |   15x |     0.4352% |    230 |
| `LEMON_3`      | Lemon ×3                     |   20x |     0.3600% |    278 |
| `ORANGE_3`     | Orange ×3                    |   25x |     0.2940% |    340 |
| `WATERMELON_3` | Watermelon ×3                |   30x |     0.1872% |    534 |
| `GRAPE_3`      | Grape ×3                     |   40x |     0.1584% |    631 |
| `BELL_2`       | Bell · Bell · any            |   10x |     0.6624% |    151 |
| `BELL_3`       | Bell ×3                      |   75x |     0.0576% |  1,736 |
| `SEVEN_3`      | Seven ×3 (jackpot)           |  200x |     0.0180% |  5,556 |

The probabilities are for the rule that actually pays. For example, three cherries count only
as `CHERRY_3`, never also as `CHERRY_1`.

## Reel strips (weights)

Each reel has integer weights. A symbol's probability is its weight divided by the reel total (100).
Later reels carry fewer cherries and sevens, which is the classic way to make the big lines rarer.

| Symbol     | Reel 1 | Reel 2 | Reel 3 |
| ---------- | -----: | -----: | -----: |
| Cherry     |     18 |     16 |     14 |
| Apple      |     16 |     16 |     17 |
| Lemon      |     15 |     15 |     16 |
| Orange     |     14 |     14 |     15 |
| Watermelon |     12 |     12 |     13 |
| Grape      |     11 |     12 |     12 |
| Bell       |      8 |      9 |      8 |
| Seven      |      6 |      6 |      5 |

## Game math (exact, from `pnpm analyze`)

These figures come from enumerating all 1,000,000 weighted reel combinations exactly. They are not estimates.

| Metric                                 | Value                |
| -------------------------------------- | -------------------- |
| Return to player (RTP)                 | **94.23%**           |
| House edge                             | 5.77%                |
| Hit frequency (any win)                | 20.17% (≈ 1 in 4.96) |
| Std deviation per spin                 | 4.51 × bet           |
| Max win                                | 200x                 |

RTP is the long-run average over a very large number of spins. It is **not** a promise about any
single player's session. With a standard deviation of 4.5x, short sessions swing widely.

### Why the extra cherry and bell rules?

The spec's example paytable (three-of-a-kind only) gives about **22% RTP** with its example weights. Players
would lose almost every spin, which doesn't feel like an arcade machine. The classic "cherry pays" and
"two bells" small wins bring the hit rate to about 1 in 5 and the RTP to about 94%.

## Validation (release gate)

- `pnpm --filter @jackpot/game-engine test` checks:
  - the config is valid, and every rule can actually be hit;
  - RTP is between 90% and 97%, and the hit rate is above 1 in 6;
  - the exact figures above haven't drifted;
  - a deterministic 400k-spin simulation lands inside 99.9% confidence intervals.
- `pnpm --filter @jackpot/game-engine test:stats` runs a 2M-spin simulation with the production RNG
  (`crypto.randomInt`).
- `pnpm simulate --spins 10000000` is a standalone Monte-Carlo report. It exits non-zero on any failed check.

Outcomes are never adjusted at runtime to reach an RTP target. Every spin the server accepts draws
exactly one outcome, and that outcome is persisted.

## Changing the math

1. Edit `default-config.ts`, or pass a JSON file to `pnpm analyze <file>` and `pnpm simulate <file>`.
2. Check the new RTP and hit frequency, and update this document and the figures pinned in `analysis.spec.ts`.
3. Run `pnpm db:seed`. A changed config is published as a **new immutable version**, and new spins use it.
   Old spins keep pointing at the version they were played on, so history still shows correctly.
