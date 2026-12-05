import { z } from 'zod';

// ---------- Requests ----------

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(20)
    .regex(/^[a-zA-Z0-9_]+$/, 'letters, numbers and underscores only'),
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(8).max(128),
});
export type RegisterRequest = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof loginSchema>;

/** "Resend verification email" / "Forgot password": just the address. */
export const emailOnlySchema = z.object({ email: z.email().trim().toLowerCase().max(254) });
export type EmailOnlyRequest = z.infer<typeof emailOnlySchema>;

/** A single-use token from an emailed link. */
export const emailTokenSchema = z.object({ token: z.string().min(20).max(200) });
export type EmailTokenRequest = z.infer<typeof emailTokenSchema>;

/** Setting a new password from an emailed reset link. Same password rules as sign-up. */
export const resetPasswordSchema = emailTokenSchema.extend({ password: z.string().min(8).max(128) });
export type ResetPasswordRequest = z.infer<typeof resetPasswordSchema>;

/** A 6-digit code from an authenticator app (spaces allowed, as apps display "123 456"). */
export const mfaCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code')),
});
export type MfaCodeRequest = z.infer<typeof mfaCodeSchema>;

export const spinRequestSchema = z.object({
  betAmount: z.number().int().positive().max(1_000_000),
});
export type SpinRequest = z.infer<typeof spinRequestSchema>;

/** `Idempotency-Key` header: a client-generated UUID per spin attempt. Retries MUST reuse it. */
export const idempotencyKeySchema = z.uuid();
export const IDEMPOTENCY_HEADER = 'idempotency-key';

export const paginationQuerySchema = z.object({
  // Opaque to clients: currently the id of the last item on the previous page.
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const uuidParamSchema = z.uuid();

export const checkoutRequestSchema = z.object({
  packId: z.string().min(1).max(64),
});
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

// ---------- Admin ----------

const creditPackFields = {
  name: z.string().trim().min(1).max(60),
  credits: z.number().int().positive().max(10_000_000),
  /** Minor units (cents). Stripe's minimum charge is 50 cents. */
  priceCents: z.number().int().min(50).max(1_000_000),
  currency: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{3}$/),
  badge: z.string().trim().max(30).nullable(),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(10_000),
};

export const creditPackInputSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9][a-z0-9-]{0,63}$/,
      'lowercase letters, numbers and dashes',
    ),
  ...creditPackFields,
  currency: creditPackFields.currency.default('usd'),
  badge: creditPackFields.badge.default(null),
  active: creditPackFields.active.default(true),
  sortOrder: creditPackFields.sortOrder.default(0),
});
export type CreditPackInput = z.infer<typeof creditPackInputSchema>;
/** Only the fields sent are changed (no defaults: a missing field is left as it is). */
export const creditPackPatchSchema = z.object(creditPackFields).partial();
export type CreditPackPatch = z.infer<typeof creditPackPatchSchema>;

/** A game configuration draft. Validated in full by the game engine. */
export const gameConfigDraftSchema = z.object({ config: z.unknown() });
export const publishGameSchema = z.object({
  config: z.unknown(),
  note: z.string().trim().max(200).optional(),
});

/** Admin tables: a server-side search and numbered pages (the response carries a total). */
export const adminPageQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type AdminPageQuery = z.infer<typeof adminPageQuerySchema>;
export const adminPlayersQuerySchema = adminPageQuerySchema;

export const WALLET_TRANSACTION_TYPES = [
  'INITIAL_CREDIT',
  'SPIN_DEDUCTION',
  'SPIN_REWARD',
  'DAILY_REWARD',
  'ADMIN_ADJUSTMENT',
  'PURCHASE',
  'PURCHASE_REVERSAL',
] as const;
/** Admin Transactions page: search by player name/email, optional type filter. */
export const adminTransactionsQuerySchema = adminPageQuerySchema.extend({
  type: z.enum(WALLET_TRANSACTION_TYPES).optional(),
});
export type AdminTransactionsQuery = z.infer<
  typeof adminTransactionsQuerySchema
>;
export type AdminPlayersQuery = AdminPageQuery;

/** Admin "Give credits": a positive whole amount and a reason for the audit log. */
export const MAX_ADMIN_GRANT = 100_000;
export const adminGrantCreditsSchema = z.object({
  amount: z.number().int().positive().max(MAX_ADMIN_GRANT),
  reason: z.string().trim().min(3, 'Say why (for the audit log)').max(120),
});
export type AdminGrantCreditsRequest = z.infer<typeof adminGrantCreditsSchema>;
