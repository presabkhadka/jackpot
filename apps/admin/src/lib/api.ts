import type {
  AdminCreditPackDto,
  AdminGameDto,
  AdminGrantCreditsRequest,
  AdminGrantResultDto,
  AdminOverviewDto,
  AdminPlayerDto,
  AdminTransactionsPage,
  ApiError as ApiErrorBody,
  AuditEntryDto,
  AuthResponse,
  CreditPackInput,
  CreditPackPatch,
  GameAnalysisResult,
  MfaSetupDto,
  MfaStatusDto,
  Page,
  PublishResultDto,
  UserDto,
} from '@jackpot/shared';
import type { GameConfig } from '@jackpot/game-engine';

export type { GameConfig };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the API.');
  }
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body as Partial<ApiErrorBody> | null;
    throw new ApiError(
      res.status,
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? `Request failed (${res.status})`,
      err?.details,
    );
  }
  return body as T;
}

const send = <T>(method: 'POST' | 'PATCH', path: string, body?: unknown) =>
  request<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const page = (
  cursor?: string,
  extra: Record<string, string | undefined> = {},
) => {
  const q = new URLSearchParams();
  if (cursor) q.set('cursor', cursor);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const GAME_SLUG = 'classic-fruits';

export const api = {
  login: (email: string, password: string) =>
    send<AuthResponse>('POST', '/auth/login', { email, password }),
  logout: () => send<void>('POST', '/auth/logout'),
  mfaStatus: () => request<MfaStatusDto>('/auth/mfa'),
  mfaSetup: () => send<MfaSetupDto>('POST', '/auth/mfa/setup'),
  mfaEnable: (code: string) => send<void>('POST', '/auth/mfa/enable', { code }),
  mfaVerify: (code: string) => send<void>('POST', '/auth/mfa/verify', { code }),
  me: () => request<UserDto & { balance: number }>('/player/me'),
  overview: () => request<AdminOverviewDto>('/admin/overview'),
  packs: () => request<AdminCreditPackDto[]>('/admin/credit-packs'),
  createPack: (body: CreditPackInput) =>
    send<AdminCreditPackDto>('POST', '/admin/credit-packs', body),
  updatePack: (slug: string, body: CreditPackPatch) =>
    send<AdminCreditPackDto>(
      'PATCH',
      `/admin/credit-packs/${encodeURIComponent(slug)}`,
      body,
    ),
  game: (slug: string) =>
    request<AdminGameDto>(`/admin/games/${encodeURIComponent(slug)}`),
  analyze: (slug: string, config: unknown) =>
    send<GameAnalysisResult>(
      'POST',
      `/admin/games/${encodeURIComponent(slug)}/analyze`,
      { config },
    ),
  publish: (slug: string, config: unknown, note?: string) =>
    send<PublishResultDto>(
      'POST',
      `/admin/games/${encodeURIComponent(slug)}/publish`,
      { config, note },
    ),
  activate: (slug: string, version: number) =>
    send<PublishResultDto>(
      'POST',
      `/admin/games/${encodeURIComponent(slug)}/versions/${version}/activate`,
    ),
  players: (q: string, pageNo: number, pageSize: number) =>
    request<Page<AdminPlayerDto>>(
      `/admin/players${page(undefined, { q, page: String(pageNo), pageSize: String(pageSize) })}`,
    ),
  grantCredits: (userId: string, body: AdminGrantCreditsRequest) =>
    send<AdminGrantResultDto>(
      'POST',
      `/admin/players/${encodeURIComponent(userId)}/credits`,
      body,
    ),
  unsuspend: (userId: string) =>
    send<void>(
      'POST',
      `/admin/players/${encodeURIComponent(userId)}/unsuspend`,
    ),
  transactions: (q: string, pageNo: number, pageSize: number, type: string) =>
    request<AdminTransactionsPage>(
      `/admin/transactions${page(undefined, { q, page: String(pageNo), pageSize: String(pageSize), type })}`,
    ),
  audit: (q: string, pageNo: number, pageSize: number) =>
    request<Page<AuditEntryDto>>(
      `/admin/audit-log${page(undefined, { q, page: String(pageNo), pageSize: String(pageSize) })}`,
    ),
};

export const keys = {
  me: ['me'] as const,
  mfa: ['mfa'] as const,
  overview: ['overview'] as const,
  packs: ['packs'] as const,
  game: (slug: string) => ['game', slug] as const,
  players: (q: string, pageNo: number, pageSize: number) =>
    ['players', q, pageNo, pageSize] as const,
  audit: (q: string, pageNo: number, pageSize: number) =>
    ['audit', q, pageNo, pageSize] as const,
  transactions: (q: string, pageNo: number, pageSize: number, type: string) =>
    ['transactions', q, pageNo, pageSize, type] as const,
};

export const money = (minor: number, currency: string) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
  }).format(minor / 100);
export const num = (n: number) => new Intl.NumberFormat('en-US').format(n);
export const pct = (n: number, digits = 2) => `${(n * 100).toFixed(digits)}%`;
export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
