# Production checklist

The API refuses to start with `NODE_ENV=production` while any of the settings marked **enforced**
are unsafe, and prints every problem at once.

## Hosts

| App   | Example origin              | Env                                            |
| ----- | --------------------------- | ---------------------------------------------- |
| Game  | `https://play.example.com`  | API `WEB_ORIGIN`; web `API_URL`                |
| Admin | `https://admin.example.com` | API `ADMIN_ORIGIN`; admin `API_URL`            |
| API   | internal (not public)       | reached only through the two Next.js apps      |

- **The game and the admin panel must be on different hostnames** (enforced). Browsers scope
  cookies by host, not port: on one host, signing in to the admin panel replaces the player's
  session in the game, and the other way round.
- Both must be **https** (enforced). Session cookies are `Secure` in production (`COOKIE_SECURE`
  defaults to true; setting it to false is refused).
- Browsers call `/api/v1/*` on their own origin and Next.js proxies it to `API_URL`, so the API can
  stay on a private network.

## API environment (`apps/api`)

| Variable                | Production value                                                    |
| ----------------------- | ------------------------------------------------------------------- |
| `NODE_ENV`              | `production` (turns the Swagger docs off, cookies `Secure`)         |
| `WEB_ORIGIN`            | the game's https origin (enforced)                                  |
| `ADMIN_ORIGIN`          | the admin panel's https origin, different host (enforced)           |
| `TRUST_PROXY_HOPS`      | proxies in front of the Next.js apps, at least 1 (enforced)         |
| `MFA_ENCRYPTION_KEY`    | `openssl rand -base64 32`, kept secret and backed up (enforced)     |
| `STRIPE_SECRET_KEY`     | live key `sk_live_…` (or a restricted `rk_live_…` key)              |
| `STRIPE_WEBHOOK_SECRET` | the live endpoint's `whsec_…` (enforced whenever Stripe is on)      |
| `SMTP_URL`              | your provider's SMTP URL, e.g. `smtps://resend:<key>@smtp.resend.com:465` (enforced) |
| `MAIL_FROM`             | a real sender on a domain with SPF/DKIM set up (enforced)           |
| `INITIAL_CREDITS`       | `0` unless sign-up credits are intended (any value farms per account) |
| `DATABASE_URL`, `REDIS_URL` | managed Postgres / Redis, with TLS and backups                  |

### `TRUST_PROXY_HOPS`

Rate limits (spins per second, sign-in attempts per minute) are keyed on the client IP, which the
API reads from `X-Forwarded-For`, trusting this many hops back from the connection it receives.

The API's connection comes from the Next.js server (which proxies `/api/v1`). Next.js only fills in
`X-Forwarded-For` when it is missing and never appends to it. So:

- **Set it to the number of proxies / load balancers in front of the Next.js apps**: one load
  balancer → `1`, CDN + load balancer → `2`.
- **Have at least one.** Next.js passes on an `X-Forwarded-For` the client sent itself, so with no
  proxy in front a client can pick its own IP. Use a load balancer or CDN that sets or appends the
  header, which every managed one does.
- Too low: players behind different addresses look like the proxy's IP and share one rate limit.
  Too high: a client-supplied `X-Forwarded-For` entry is trusted, so limits can be dodged.

Account-level protections don't depend on this: the 10-wrong-passwords lockout is per email, and
2FA attempts are per account.

## Stripe

1. Create a webhook endpoint at `https://play.example.com/api/v1/payments/webhook`.
2. Subscribe it to these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`
   - `charge.dispute.created`
3. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.

Without the refund and dispute events, refunded or charged-back credits are never taken back.

## Admins

- Grant roles from the server only: `pnpm admin:grant <email>`. There is no HTTP route for it.
- Every admin sets up two-factor sign-in on their first admin sign-in. Admin routes refuse
  sessions that haven't passed a code.
- Lost authenticator: `pnpm admin:reset-mfa <email>`.
- Keep `MFA_ENCRYPTION_KEY` with your other secrets. If it's lost or changed, existing 2FA setups
  stop working, and every admin must be reset with `admin:reset-mfa`.

## Security headers

- **Game and admin:** both Next.js apps send `Content-Security-Policy: frame-ancestors 'none'`,
  `X-Frame-Options: DENY`, `nosniff`, a strict referrer policy and COOP. In production they also
  send HSTS. Other sites can't frame the game to trick players into clicking SPIN or BUY.
- **API:** sends helmet's headers. In production it also sends a `default-src 'none'` CSP, since it
  only returns JSON and redirects.
- **Not yet:** a full script-source CSP for the Next.js apps. That needs per-request nonces, so add
  it if you load third-party scripts.

## Deploying

1. `pnpm install --frozen-lockfile && pnpm build`
2. `pnpm --filter api db:deploy`: applies migrations, including the database triggers that keep
   balances equal to the ledger. Never use `migrate dev` or `db push` against production.
3. Start the API, then the web and admin apps.
4. Check that `https://play.example.com/api/v1/health` responds, and that
   `https://play.example.com/api/docs` does **not** (Swagger is off in production).
