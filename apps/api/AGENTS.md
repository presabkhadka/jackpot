# AGENTS.md — apps/api

NestJS 12 (ESM-only: relative imports end in `.js`, use `import.meta.dirname`, tests run on Vitest with `vi.fn()`).
Docs index: https://docs.nestjs.com/llms.txt

## Layout
- `src/modules/{auth,wallet,game,spins,players,health}`: feature modules. `src/common`: errors, decorators, helpers.
- `src/database/prisma.service.ts`: Prisma 7 with the `@prisma/adapter-pg` driver adapter. The client is generated into `src/generated/prisma` (gitignored; `pnpm db:generate`).
- Game logic lives in `packages/game-engine`. API contract types and zod schemas live in `packages/shared`.

## Rules that must not be broken
- Only `WalletService` changes balances, always inside the caller's transaction, and always with a ledger row.
- Spin outcomes come only from the injected `SPIN_RNG` (`crypto.randomInt`). Never re-roll or adjust an outcome.
- `spins`, `wallet_transactions` and `game_versions` are append-only (DB triggers). A config change means a new GameVersion (`publishGameVersion`).
- Credits are BIGINT in the DB and integers in JSON (`toCredits`). No floats.
- Validation: pass a zod schema from `@jackpot/shared` to `@Body({ schema })` / `@Query({ schema })`. The global `StandardSchemaValidationPipe` maps failures to `VALIDATION_FAILED`.
- Errors: throw `ApiException(status, code, message)`. Add new codes to `ApiErrorCode` in `packages/shared`.
- Every route needs a session unless it is marked `@Public()`.

## Testing
- Unit: `pnpm test` (`src/**/*.spec.ts`).
- Integration: `pnpm test:int` (`test/*.e2e-spec.ts`). It uses the `jackpot_test` DB and Redis db 1. Force outcomes with `ctx.rng.force(...)` and the values in `OUTCOMES` (test/helpers.ts).
