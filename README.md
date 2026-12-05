# Fruit Machine Arcade

Browser arcade fruit machine. Players buy **credit packs** with Stripe and spin with those credits.
Credits are for play only: they can never be cashed out, transferred or exchanged for prizes.

```
apps/web/               Next.js 16 frontend (the arcade cabinet, credit store, Google sign-in)
apps/admin/             Next.js 16 admin panel (shadcn/ui): game config editor, credit packs, players, audit log, Claude assistant
apps/api/               NestJS 12 REST API (modular monolith) + Prisma 7 / PostgreSQL + Redis
packages/game-engine/   Pure TypeScript game engine: weighted reels, paytable, exact RTP math, simulator
packages/shared/        API contract: zod request schemas + response DTO types (for the API and the web app)
docs/GAME_RULES.md      Paytable, reel weights, RTP / house edge, how to change the math
```

## Quick start

Requirements: Node 24, pnpm 12, Docker (with Compose).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm db:up            # Postgres :5434, Redis :6380, Mailpit :1025/:8025 (docker-compose)
pnpm db:migrate       # apply migrations
pnpm db:seed          # publish the "classic-fruits" game (v1)
pnpm dev              # web :3000, admin :3001, API :4000
pnpm admin:grant you@example.com   # make an existing account an admin
```

Open http://localhost:3000, create a player and spin. Sign-up emails a confirmation link: in
development every email lands in Mailpit at http://localhost:8025. The web app proxies `/api/v1/*` to the
API (`API_URL` in `apps/web/.env.local`, see `apps/web/.env.example`), so the session cookie is
same-origin.

- Swagger UI: http://localhost:4000/api/docs (only when not in production)
- Health: http://localhost:4000/api/v1/health

On macOS with Colima, if `docker` can't find the daemon, run
`export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock`.

## Scripts (repo root)

| Command          | What it does                                                    |
| ---------------- | --------------------------------------------------------------- |
| `pnpm dev`       | Watch-mode packages + API + web                                |
| `pnpm build`     | Build everything                                                |
| `pnpm test`      | Unit tests (engine incl. statistical simulation, API units)     |
| `pnpm test:int`  | API integration tests against `jackpot_test` DB + Redis db 1    |
| `pnpm typecheck` | Type-check all packages                                         |
| `pnpm analyze`   | Exact RTP / hit-frequency report of the default game config     |
| `pnpm simulate`  | Monte-Carlo validation with the production RNG (`--spins N`)    |
| `pnpm db:migrate` / `db:seed` | Prisma migrate dev / publish default game        |

## API (v1)

All routes are prefixed with `/api/v1`. Auth uses a session cookie (`jackpot_session`, httpOnly,
SameSite=Lax), so browsers must send credentials (`credentials: 'include'`).

| Method | Path                              | Auth | Notes |
| ------ | --------------------------------- | ---- | ----- |
| POST   | `/auth/register`                  | –    | `{username, email, password}` → `{status: 'VERIFY_EMAIL', email}`; emails a confirmation link, no session yet |
| POST   | `/auth/verify-email`              | –    | `{token}` from the link → user + balance; confirms the email and sets the cookie |
| POST   | `/auth/resend-verification`       | –    | `{email}` → 204 always (no account enumeration); at most one email a minute |
| POST   | `/auth/login`                     | –    | `{email, password}`; sets the cookie. 403 `EMAIL_NOT_VERIFIED` until the email is confirmed |
| POST   | `/auth/forgot-password`           | –    | `{email}` → 204 always; emails a reset link (1 hour, single use), or a "sign in with Google" note |
| POST   | `/auth/reset-password`            | –    | `{token, password}` → user + balance; sets the password, signs out every other session, sets the cookie |
| POST   | `/auth/logout`                    | –    | Revokes the session server-side |
| GET    | `/player/me`                      | ✓    | Profile + balance |
| GET    | `/player/stats`                   | ✓    | Spins, wins, wagered, rewards, biggest win |
| GET    | `/wallet`                         | ✓    | `{balance}` |
| GET    | `/wallet/transactions`            | ✓    | Ledger, newest first, `?limit=&cursor=` |
| GET    | `/games`                          | –    | Active games |
| GET    | `/games/:gameId`                  | –    | `:gameId` = UUID or slug (`classic-fruits`) |
| GET    | `/games/:gameId/configuration`    | –    | Symbols, bets, paytable, reel stop timings, RTP. Reel weights are not exposed |
| POST   | `/games/:gameId/spins`            | ✓    | Header `Idempotency-Key: <uuid>`, body `{betAmount}` |
| GET    | `/spins`                          | ✓    | History, newest first. `?limit=1` = last spin (refresh recovery) |
| GET    | `/spins/:spinId`                  | ✓    | One spin (own spins only) |
| GET    | `/health`                         | –    | DB + Redis status |

Example spin response:

```json
{
  "id": "01a2400e-8242-7383-9990-697c218344fb",
  "gameId": "01a2400e-5640-765b-bdd0-3319884f6593",
  "gameVersion": 1,
  "status": "COMPLETED",
  "betAmount": 10,
  "reels": ["SEVEN", "SEVEN", "SEVEN"],
  "isWinner": true,
  "multiplier": 200,
  "winningRule": { "id": "SEVEN_3", "name": "Three sevens", "tier": "JACKPOT" },
  "payoutAmount": 2000,
  "balance": 2990,
  "createdAt": "2026-12-04T07:57:02.404Z"
}
```

Errors always look like `{ "statusCode", "code", "message", "details"? }`. The stable codes are listed in
`ApiErrorCode` (`packages/shared/src/dto.ts`), for example `INSUFFICIENT_CREDITS`, `INVALID_BET`,
`IDEMPOTENCY_KEY_REUSED` and `RATE_LIMITED`.

### Frontend contract for spins

- Generate a fresh `crypto.randomUUID()` **per spin attempt** and keep it (e.g. in `sessionStorage`)
  until the result is shown. On a network error or page refresh, **retry with the same key**. You
  get the original result back, and the player is never charged twice.
- Animate the reels until the response arrives, then stop them on `reels`. Use
  `configuration.presentation.reelStopMs` for timing. The animation never decides the outcome.
- After a refresh, `GET /spins?limit=1` returns the last settled spin.

## How correctness is guaranteed

- **Server-authoritative RNG.** Outcomes come from `crypto.randomInt` with weighted selection inside the API.
- **One transaction per spin.** It covers the debit, the outcome, the spin record, the reward and the ledger rows.
  Any failure rolls back all of it.
- **No double spending.** The debit is a single conditional `UPDATE … WHERE balance >= bet`. Its row lock
  serializes concurrent spins on a wallet.
- **Idempotency.** `UNIQUE (user_id, idempotency_key)` in Postgres is the source of truth, and Redis is only a
  cache. Concurrent duplicates collapse into one spin.
- **Ledger.** Every balance change writes an immutable `wallet_transactions` row, and
  `wallets.balance = SUM(amount)`. Postgres triggers reject UPDATE and DELETE on the ledger, spins and game versions.
  CHECK constraints keep balances non-negative.
- **Versioned game config.** Each spin references the immutable config version it was played on.
- **Rate limiting.** Redis-backed limits shared by all instances: per user for spins, per IP for auth.

The integration tests (`apps/api/test`) cover all of the above, including 20 parallel spins
competing for the same credits and forced failures after the debit.

## Configuration

Going to production: see [docs/PRODUCTION.md](docs/PRODUCTION.md). With `NODE_ENV=production` the
API refuses to start on unsafe settings (http origins, the admin panel on the game's hostname,
missing webhook secret, no 2FA encryption key, unset `TRUST_PROXY_HOPS`).

See `apps/api/.env.example` for every variable. Key ones: `DATABASE_URL`, `REDIS_URL`,
`WEB_ORIGIN` (CORS origin for the web app), `INITIAL_CREDITS` (default **0**: no free credits),
`SESSION_TTL_SECONDS`, `COOKIE_SECURE` (defaults to on in production), `SPIN_RATE_LIMIT_PER_SECOND`,
`AUTH_RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY_HOPS`. Google and Stripe are optional: leave their
variables empty and the Google button and the credit store simply don't show.

### Email

The API sends sign-up confirmation (and password reset) emails over SMTP, so any provider works:
set `SMTP_URL` (e.g. `smtps://resend:<api-key>@smtp.resend.com:465`) and `MAIL_FROM`. In
development it defaults to the Mailpit container (`smtp://localhost:1025`, inbox at
http://localhost:8025). Password accounts can't sign in until they open the link (single use,
24 hours; asking again cancels the old link). Google accounts are verified by Google. Accounts
that existed before verification was added count as verified.

**Forgot password** (link on the login screen) emails a reset link: single use, 1 hour, only the
newest works, at most one email a minute, and the answer is the same whether or not the email is
registered. Setting the new password confirms the email, clears a failed-login lock, signs out
every other session, and signs the player in. It doesn't skip an admin's two-factor code.
Google-only accounts get an email telling them to use Google instead.

### Sign in with Google

1. In Google Cloud Console → APIs & Services → Credentials, create an **OAuth client ID** (Web application).
2. Authorized redirect URI: `${WEB_ORIGIN}/api/v1/auth/google/callback` (locally `http://localhost:3000/api/v1/auth/google/callback`).
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/api/.env`.

Authorization-code flow with PKCE, state and nonce. Accounts are matched by Google's `sub`. A Google
email that already belongs to a password account is **not** linked automatically (that would let
someone pre-register a victim's email); the player is told to log in with their password instead.

### Credit packs and Stripe

1. Set `STRIPE_SECRET_KEY` (test mode `sk_test_…`) in `apps/api/.env`.
2. Forward webhooks locally: `stripe listen --forward-to localhost:4000/api/v1/payments/webhook`,
   and put the `whsec_…` it prints in `STRIPE_WEBHOOK_SECRET`. In production, subscribe the webhook
   endpoint to `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded` and
   `charge.dispute.created`.
3. Pay with a test card such as `4242 4242 4242 4242`.

The store sends players to Stripe Checkout. Credits are added **only** by the signed webhook
(`checkout.session.completed` / `async_payment_succeeded`), exactly once per purchase, after the
amount and currency are checked against the order. Packs live in the `credit_packs` table and are
edited in the admin panel; each purchase keeps a snapshot of the credits and price it was sold at.
Refunds and chargebacks take the credits back. A full refund (`charge.refunded`) or a chargeback
(`charge.dispute.created`) reverses the purchase once, writing a `PURCHASE_REVERSAL` ledger row for
as many of its credits as the wallet still holds (never below zero). The account is **suspended**
(no spins, no purchases) after any chargeback, and after a refund whose credits were already spent.
An admin can lift a suspension on the Players page (audited); credits taken back stay taken. A
partial refund leaves the credits alone and is only logged.

Credit safety is also enforced in the database: a deferred constraint trigger rejects any
transaction that leaves a wallet balance different from the sum of its ledger, purchases are final
once they leave PENDING (except a completed purchase may be reversed once), and spins debit with a conditional update, so nobody plays without credits.

## Admin panel (`apps/admin`)

http://localhost:3001. Sign in with an account that has the `ADMIN` role. Roles are only granted
from the command line: `pnpm admin:grant <email>` / `pnpm admin:revoke <email>`. The API checks
the role on every `/admin` request and writes every change to an append-only audit log.

Admin routes also need **two-factor sign-in** (TOTP, any authenticator app). After the password,
the admin panel asks for a 6-digit code; the first time, it shows a QR code to set the app up. The
API refuses `/admin` requests from sessions that haven't passed a code, so a stolen password alone
can't change packs or publish a game. Each code works once, 5 wrong codes lock 2FA for 15 minutes,
and the secrets are encrypted at rest with `MFA_ENCRYPTION_KEY`. Lost phone:
`pnpm admin:reset-mfa <email>`, and the admin sets it up again at their next sign-in. Playing the
game never needs a code.

Password sign-in is also limited per account: 10 wrong passwords for an email lock it for 15
minutes, whichever IPs they come from (on top of the per-IP rate limit).

- **Game config**: symbols, reel weights, prizes (in the order players see them), bets and reel
  timing. Every edit is analyzed exactly (RTP, hit frequency, volatility, odds per prize).
  Publishing creates a new immutable version; it is refused at 99% RTP or more. Any earlier version
  can be made live again.
- **Credit packs**: create, edit, put on or take off sale. Packs are never deleted.
- **Players** and **Audit log**.
- **Give credits**: give a player free credits (up to 100,000 at a time) with a reason. It goes
  through the wallet as an `ADMIN_ADJUSTMENT` ledger row and is written to the audit log. Also
  reachable from each row on the Players page.
- **Assistant**: chat with Claude (Vercel AI SDK UI `useChat` in the browser; the route handler
  calls Claude through `@anthropic-ai/sdk`, default model `claude-opus-5-5`). It can analyze configs
  and propose one as a card you load into the draft. It cannot publish anything. Set
  `ANTHROPIC_API_KEY` in `apps/admin/.env` (see `apps/admin/.env.example`) or run `ant auth login`
  on your machine; without credentials the rest of the admin works and the assistant says so.

## Frontend notes (`apps/web`)

- `src/lib/spin-machine.ts`: the cabinet state machine (IDLE → SPINNING → REVEALING → WINNING/LOSING, plus ERROR).
  It is pure and unit-tested. `src/hooks/useSlotMachine.ts` drives it with the API, timers and sound.
- The reels animate until the server answers, then each one decelerates through its strip and lands on the server's symbol at `presentation.reelStopMs`. Winning reels stay lit until the next spin, also after a refresh.
  The new balance and the history row appear only **after** the last reel stops.
- Every spin attempt gets an `Idempotency-Key`, saved in `sessionStorage` until the reveal finishes. A refresh
  or a "Retry spin" after a network error re-sends the same key, so the player sees the original
  result and is charged once.
- **AUTO ×10** plays 10 ordinary spins back to back. Each one has its own `Idempotency-Key` and debit, and there is no batch endpoint.
  Autoplay stops early on STOP, on an error, or when the balance can't cover the bet. The bet is locked while it runs.
- Sounds use the Web Audio API: the reel loop is `public/sounds/spinner.mp3`; wins play `jackpotwin.mp3` (7·7·7) or `arcadewin.mp3` (every other win); clicks are synthesized. Mute is remembered. Space bar spins.
  `prefers-reduced-motion` is respected.
- `src/proxy.ts` sends visitors without a session cookie to `/login`. The API still validates every request.

## Not yet built

Leaderboard, achievements, artwork for symbols added
in the admin (they show as text), production Dockerfiles / CI. Cash-out and prizes are permanently out of scope.
