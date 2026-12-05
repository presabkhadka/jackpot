// Response shapes of the REST API (v1). Credits are integers serialized as JSON numbers.

/** One numbered page of a table, with the total across all pages. */
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

export interface Paginated<T> {
  items: T[];
  /** Pass as `?cursor=` to get the next page; null when there are no more items. */
  nextCursor: string | null;
}

export type UserRole = 'PLAYER' | 'ADMIN';

export interface UserDto {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface AuthResponse {
  user: UserDto;
  balance: number;
}

export interface WalletDto {
  balance: number;
  updatedAt: string;
}

export type WalletTransactionType =
  | 'INITIAL_CREDIT'
  | 'SPIN_DEDUCTION'
  | 'SPIN_REWARD'
  | 'DAILY_REWARD'
  | 'ADMIN_ADJUSTMENT'
  | 'PURCHASE'
  | 'PURCHASE_REVERSAL';

export interface WalletTransactionDto {
  id: string;
  type: WalletTransactionType;
  /** Signed: negative for deductions. */
  amount: number;
  balanceAfter: number;
  referenceId: string | null;
  description: string | null;
  createdAt: string;
}

/** A ledger entry with the player it belongs to (admin Transactions page). */
export interface AdminTransactionDto extends WalletTransactionDto {
  userId: string;
  username: string;
}

/** A page of the ledger, plus credits in/out across every entry that matches the filter. */
export interface AdminTransactionsPage extends Page<AdminTransactionDto> {
  creditsIn: number;
  creditsOut: number;
}

export interface GameSummaryDto {
  id: string;
  slug: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
}

export type WinTier = 'SMALL' | 'MEDIUM' | 'BIG' | 'JACKPOT';

export interface PayRuleDto {
  id: string;
  name: string;
  /** Symbol id per reel, or "ANY". */
  pattern: string[];
  multiplier: number;
  tier: WinTier;
}

/** Public game configuration: what the UI needs to render the machine. Reel weights are not exposed. */
export interface GameConfigurationDto {
  gameId: string;
  version: number;
  reelCount: number;
  symbols: Array<{ id: string; name: string }>;
  bets: number[];
  paytable: PayRuleDto[];
  presentation: { reelStopMs: number[] };
  /** Theoretical return to player in basis points (9423 = 94.23%). */
  rtpBasisPoints: number;
}

export type SpinStatus = 'COMPLETED';

export interface SpinDto {
  id: string;
  gameId: string;
  gameVersion: number;
  status: SpinStatus;
  betAmount: number;
  reels: string[];
  isWinner: boolean;
  multiplier: number;
  winningRule: { id: string; name: string; tier: WinTier } | null;
  payoutAmount: number;
  /** Wallet balance right after this spin settled. */
  balance: number;
  createdAt: string;
}

export interface PlayerStatsDto {
  balance: number;
  totalSpins: number;
  totalWins: number;
  totalWagered: number;
  totalRewards: number;
  biggestWin: number;
  /** totalRewards / totalWagered; null before the first spin. */
  personalReturn: number | null;
}

export type ApiErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_TAKEN'
  | 'USERNAME_TAKEN'
  | 'NOT_FOUND'
  | 'GAME_INACTIVE'
  | 'INVALID_BET'
  | 'INSUFFICIENT_CREDITS'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'RATE_LIMITED'
  | 'PAYMENTS_UNAVAILABLE'
  | 'INVALID_PACK'
  | 'INVALID_WEBHOOK'
  | 'FORBIDDEN'
  | 'INVALID_GAME_CONFIG'
  | 'SLUG_TAKEN'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_LOCKED'
  | 'EMAIL_NOT_VERIFIED'
  | 'INVALID_TOKEN'
  | 'MFA_REQUIRED'
  | 'MFA_SETUP_REQUIRED'
  | 'MFA_ALREADY_ENABLED'
  | 'INVALID_MFA_CODE'
  | 'INTERNAL_ERROR';

export interface ApiError {
  statusCode: number;
  code: ApiErrorCode;
  message: string;
  details?: unknown;
}

/** Sign-up doesn't sign in: the player confirms their email first (link sent to `email`). */
export interface RegisterResponse {
  status: 'VERIFY_EMAIL';
  email: string;
}

// ---------- Admin two-factor sign-in ----------

export interface MfaStatusDto {
  /** Admin accounts must use two-factor sign-in for the admin panel. */
  required: boolean;
  /** An authenticator app is set up for this account. */
  enrolled: boolean;
  /** This session has passed a code. */
  verified: boolean;
}

export interface MfaSetupDto {
  /** Base32 secret, for typing into the app by hand. */
  secret: string;
  /** otpauth:// URI to show as a QR code. */
  otpauthUrl: string;
}

// ---------- Sign-in providers ----------

/** Which sign-in methods the server has configured. */
export interface AuthProvidersDto {
  password: true;
  google: boolean;
}

/**
 * `?error=` values the OAuth callback can send back to /login.
 * - `oauth_email_in_use`: a password account already uses that email (accounts are never linked automatically).
 * - `oauth_unverified_email`: Google hasn't verified the email.
 * - `oauth_failed`: the state didn't match, the user cancelled, or Google returned an error.
 */
export type OAuthErrorCode =
  'oauth_email_in_use' | 'oauth_unverified_email' | 'oauth_failed';

// ---------- Payments ----------

export interface CreditPackDto {
  id: string;
  name: string;
  credits: number;
  priceCents: number;
  currency: string;
  badge: string | null;
}

export interface PaymentsInfoDto {
  /** False when Stripe isn't configured on the server: hide the store. */
  enabled: boolean;
  packs: CreditPackDto[];
}

export interface CheckoutResponse {
  purchaseId: string;
  /** Stripe-hosted Checkout page; redirect the browser here. */
  url: string;
}

export type PurchaseStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'EXPIRED' | 'REFUNDED' | 'DISPUTED';

export interface PurchaseDto {
  id: string;
  packId: string;
  credits: number;
  priceCents: number;
  currency: string;
  status: PurchaseStatus;
  createdAt: string;
  completedAt: string | null;
}

// ---------- Admin ----------

export interface AdminCreditPackDto extends CreditPackDto {
  /** Internal row id (`id` above is the public slug). */
  uuid: string;
  active: boolean;
  sortOrder: number;
  /** Completed purchases of this pack. */
  sold: number;
  createdAt: string;
  updatedAt: string;
}

export interface RuleStatsDto {
  ruleId: string;
  name: string;
  multiplier: number;
  probability: number;
  rtpContribution: number;
  oneIn: number;
}

/** Exact maths of a game configuration (full enumeration), shown before publishing. */
export interface GameAnalysisDto {
  rtp: number;
  hitFrequency: number;
  houseEdge: number;
  stdDev: number;
  maxMultiplier: number;
  totalCombinations: string;
  rules: RuleStatsDto[];
  /** Per reel: symbol -> probability. */
  symbolProbabilities: Array<Record<string, number>>;
  /** Non-blocking advice (e.g. RTP outside the usual range). */
  warnings: string[];
}

export interface ConfigIssueDto {
  path: string;
  message: string;
}

export type GameAnalysisResult =
  | { valid: true; analysis: GameAnalysisDto }
  | { valid: false; issues: ConfigIssueDto[] };

export interface AdminGameVersionDto {
  version: number;
  rtpBasisPoints: number;
  createdAt: string;
  spins: number;
}

export interface AdminGameDto {
  id: string;
  slug: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  currentVersion: number;
  /** Full config of the current version, including reel weights. */
  config: unknown;
  versions: AdminGameVersionDto[];
}

export interface PublishResultDto {
  version: number;
  created: boolean;
  rtpBasisPoints: number;
}

export interface AdminOverviewDto {
  players: number;
  playersToday: number;
  spinsToday: number;
  wageredToday: number;
  paidOutToday: number;
  /** Completed purchases, all time, per currency in minor units. */
  revenue: Array<{ currency: string; amountCents: number; purchases: number }>;
  revenueToday: Array<{
    currency: string;
    amountCents: number;
    purchases: number;
  }>;
  creditsInCirculation: number;
  recentPurchases: Array<PurchaseDto & { username: string }>;
}

export interface AdminPlayerDto {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  balance: number;
  spins: number;
  /** Credits bet on all spins. */
  wagered: number;
  /** Credits won back on all spins. */
  won: number;
  /** won - wagered: positive when the player is up, negative when they have lost credits. */
  net: number;
  purchases: number;
  google: boolean;
  /** Set while the account is suspended (after a chargeback or an unrecoverable refund). */
  suspendedAt: string | null;
  suspendedReason: string | null;
  createdAt: string;
}

export interface AdminGrantResultDto {
  userId: string;
  username: string;
  amount: number;
  /** The player's balance after the grant. */
  balance: number;
}

export interface AuditEntryDto {
  id: string;
  admin: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
}
