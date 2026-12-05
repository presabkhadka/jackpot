import type {
  ApiError as ApiErrorBody,
  ApiErrorCode,
  AuthProvidersDto,
  AuthResponse,
  CheckoutResponse,
  GameConfigurationDto,
  LoginRequest,
  Paginated,
  PaymentsInfoDto,
  PlayerStatsDto,
  PurchaseDto,
  RegisterRequest,
  RegisterResponse,
  SpinDto,
  UserDto,
  WalletDto,
} from '@jackpot/shared';

/** Error thrown for any non-2xx API response (or a network failure: status 0). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** True when retrying the same request might succeed (the server never settled it, or we can't tell). */
  get isRetryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Connection lost. Check your network and try again.');
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body as Partial<ApiErrorBody> | null;
    throw new ApiError(res.status, err?.code ?? 'INTERNAL_ERROR', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return body as T;
}

const post = <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers });

export type Me = UserDto & { balance: number };

export const api = {
  register: (body: RegisterRequest) => post<RegisterResponse>('/auth/register', body),
  verifyEmail: (token: string) => post<AuthResponse>('/auth/verify-email', { token }),
  resendVerification: (email: string) => post<void>('/auth/resend-verification', { email }),
  forgotPassword: (email: string) => post<void>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => post<AuthResponse>('/auth/reset-password', { token, password }),
  login: (body: LoginRequest) => post<AuthResponse>('/auth/login', body),
  logout: () => post<void>('/auth/logout'),
  me: () => request<Me>('/player/me'),
  stats: () => request<PlayerStatsDto>('/player/stats'),
  wallet: () => request<WalletDto>('/wallet'),
  configuration: (game: string) => request<GameConfigurationDto>(`/games/${encodeURIComponent(game)}/configuration`),
  spins: (limit = 5) => request<Paginated<SpinDto>>(`/spins?limit=${limit}`),
  providers: () => request<AuthProvidersDto>('/auth/providers'),
  payments: () => request<PaymentsInfoDto>('/payments'),
  checkout: (packId: string) => post<CheckoutResponse>('/payments/checkout', { packId }),
  purchase: (id: string) => request<PurchaseDto>(`/payments/purchases/${encodeURIComponent(id)}`),
  spin: (game: string, betAmount: number, idempotencyKey: string) =>
    post<SpinDto>(`/games/${encodeURIComponent(game)}/spins`, { betAmount }, { 'Idempotency-Key': idempotencyKey }),
};

export const queryKeys = {
  me: ['me'] as const,
  stats: ['stats'] as const,
  wallet: ['wallet'] as const,
  configuration: (game: string) => ['configuration', game] as const,
  spins: ['spins'] as const,
  providers: ['providers'] as const,
  payments: ['payments'] as const,
  purchase: (id: string) => ['purchase', id] as const,
};

/** Full-page navigation that starts Google sign-in (the API redirects to Google). */
export const googleSignInUrl = (returnTo = '/') => `/api/v1/auth/google?returnTo=${encodeURIComponent(returnTo)}`;

/** The game this cabinet plays. */
export const GAME_SLUG = 'classic-fruits';
