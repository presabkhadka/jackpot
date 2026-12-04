import type { SpinDto } from '@jackpot/shared';
import type { ApiError } from './api';

/**
 * Cabinet state machine (spec section 9.3). The server decides every outcome; this
 * only sequences the presentation of a result it has already received.
 *
 *   IDLE ──START──▶ SPINNING ──RESULT──▶ REVEALING ──LOCK×n, SETTLE──▶ WINNING | LOSING
 *                      │                                                   │
 *                      └──FAIL──▶ ERROR ◀──────────────────────────────────┘ (START again)
 */
export type Phase =
  'IDLE' | 'SPINNING' | 'REVEALING' | 'WINNING' | 'LOSING' | 'ERROR';

export interface MachineState {
  phase: Phase;
  /** False until the real reels are known (restored spin, or a fresh start), so placeholders never flash. */
  ready: boolean;
  /** Symbol shown on the center line of each reel (while locked). */
  reels: string[];
  /** Which reels have stopped. All true when idle. */
  locked: boolean[];
  /** The settled spin being revealed / last shown. */
  result: SpinDto | null;
  error: ApiError | null;
  /** Balance to display instead of the wallet query while a spin is in flight. */
  balanceOverride: number | null;
}

export type MachineAction =
  | { type: 'START'; balanceAfterBet: number | null }
  | { type: 'RESULT'; spin: SpinDto }
  | { type: 'LOCK'; index: number }
  | { type: 'SETTLE' }
  | { type: 'FAIL'; error: ApiError }
  | { type: 'RESTORE'; spin: SpinDto }
  | { type: 'RESET_REELS'; reels: string[] };

export function initialMachine(reels: string[]): MachineState {
  return {
    phase: 'IDLE',
    ready: false,
    reels,
    locked: reels.map(() => true),
    result: null,
    error: null,
    balanceOverride: null,
  };
}

export const isBusy = (phase: Phase) =>
  phase === 'SPINNING' || phase === 'REVEALING';

export function machineReducer(
  state: MachineState,
  action: MachineAction,
): MachineState {
  switch (action.type) {
    case 'START':
      if (isBusy(state.phase)) return state;
      return {
        ...state,
        ready: true,
        phase: 'SPINNING',
        locked: state.reels.map(() => false),
        result: null,
        error: null,
        balanceOverride: action.balanceAfterBet,
      };
    case 'RESULT':
      if (state.phase !== 'SPINNING') return state;
      return {
        ...state,
        phase: 'REVEALING',
        result: action.spin,
        // Hide the payout until the reels have stopped.
        balanceOverride: action.spin.balance - action.spin.payoutAmount,
      };
    case 'LOCK': {
      if (state.phase !== 'REVEALING' || !state.result) return state;
      const reels = [...state.reels];
      const locked = [...state.locked];
      reels[action.index] = state.result.reels[action.index]!;
      locked[action.index] = true;
      return { ...state, reels, locked };
    }
    case 'SETTLE':
      if (state.phase !== 'REVEALING' || !state.result) return state;
      return {
        ...state,
        phase: state.result.isWinner ? 'WINNING' : 'LOSING',
        reels: [...state.result.reels],
        locked: state.reels.map(() => true),
        balanceOverride: null,
      };
    case 'FAIL':
      return {
        ...state,
        phase: 'ERROR',
        error: action.error,
        locked: state.reels.map(() => true),
        balanceOverride: null,
      };
    case 'RESTORE':
      if (isBusy(state.phase)) return state;
      return {
        ...state,
        phase: 'IDLE',
        ready: true,
        reels: [...action.spin.reels],
        locked: action.spin.reels.map(() => true),
        result: action.spin,
      };
    case 'RESET_REELS':
      if (isBusy(state.phase) || state.result) return state;
      return {
        ...state,
        ready: true,
        reels: action.reels,
        locked: action.reels.map(() => true),
      };
  }
}

/**
 * When to lock each reel, in ms from now. Reels stop at their configured times
 * (e.g. 1.5s / 2.0s / 2.5s from the press). If the server answered late, the
 * whole sequence shifts so the first reel still gets `lead` ms of visible
 * spinning after the result arrives and the gaps between reels are kept.
 */
/** Number of spins one press of AUTO plays. */
export const AUTO_SPIN_COUNT = 10;

export type AutoStep = 'idle' | 'wait' | 'spin' | 'stop';

/**
 * What autoplay should do next. `spin` means: once the pause after the last
 * result has passed, start the next spin. Each auto spin is an ordinary server
 * spin (own Idempotency-Key, own debit), so this only decides *when* to press SPIN.
 */
export function autoSpinStep(
  phase: Phase,
  remaining: number,
  balance: number | undefined,
  bet: number,
): AutoStep {
  if (remaining <= 0) return 'idle';
  if (isBusy(phase)) return 'wait';
  if (phase === 'ERROR') return 'stop';
  if (balance === undefined) return 'wait';
  if (balance < bet) return 'stop';
  return 'spin';
}

export function lockDelays(
  reelStopMs: number[],
  elapsedMs: number,
  lead = 300,
): number[] {
  const first = reelStopMs[0] ?? 0;
  const shift = Math.max(0, elapsedMs + lead - first);
  return reelStopMs.map((t) => Math.max(0, t + shift - elapsedMs));
}

/** How long a reel takes to slow down onto its result, bounce included. */
export const REEL_STOP_MS = 500;
/** Full spinning speed, in symbols per second. Every reel spins at exactly this speed. */
export const REEL_SPEED = 20;
/**
 * Every stop covers the same ground: the reel lands STOP_SYMBOLS cells past
 * the cell it is on when the stop starts (minus the fraction of the cell already
 * covered), so all stops look and sound the same.
 */
export const STOP_SYMBOLS = 4;
/** How far past the line a reel overshoots before settling back, in symbols. */
export const REEL_OVERSHOOT = 0.12;

/**
 * When a reel starts slowing down and when it lands. It lands at the configured
 * stop time where possible, so it starts decelerating REEL_STOP_MS earlier.
 */
export function stopSchedule(lockDelaysMs: number[], stopMs = REEL_STOP_MS) {
  return lockDelaysMs.map((delay) => {
    const lockAt = Math.max(0, delay - stopMs);
    return { lockAt, landAt: lockAt + stopMs };
  });
}

/** Win sound: 7·7·7, or any other win. */
export type WinSound = 'jackpot' | 'arcade';

export function winSoundFor(pattern: readonly string[] | undefined): WinSound {
  if (!pattern?.length) return 'arcade';
  const fixed = pattern.filter((p) => p !== 'ANY');
  if (fixed.length === pattern.length && fixed.every((p) => p === 'SEVEN'))
    return 'jackpot';
  return 'arcade';
}

/** Symbols drawn above/below the center line: their neighbours on the strip (visual only). */
export function neighbours(order: string[], symbol: string): [string, string] {
  const n = order.length;
  const i = Math.max(0, order.indexOf(symbol));
  return [order[(i - 1 + n) % n]!, order[(i + 1) % n]!];
}

/**
 * Where to put a reel (strip position, in symbols) as its stop begins, and how
 * far it then travels, so that `target` lands on the line after a fixed-length
 * stop. The new position keeps the old fraction of a cell, so the strip stays
 * aligned and only the (fast-moving, blurred) symbols change, once.
 */
export function planStop(
  pos: number,
  target: number,
  symbols: number,
  cells = STOP_SYMBOLS,
): { from: number; distance: number } {
  const frac = pos - Math.floor(pos);
  const from = (((target - cells + frac) % symbols) + symbols) % symbols;
  return { from, distance: cells - frac };
}

/**
 * Position along a slowdown (cubic Hermite) at progress u in [0, 1]: it starts
 * at the reel's current speed (`speedTimesDuration` = speed * seconds), covers
 * `distance` and ends at rest, so the hand-over from spinning is seamless.
 */
export function slowdown(
  u: number,
  speedTimesDuration: number,
  distance: number,
): number {
  return (
    speedTimesDuration * (u - 2 * u * u + u * u * u) +
    distance * (3 * u * u - 2 * u * u * u)
  );
}

/** Speed along the slowdown at progress u, in symbols per unit of progress. */
export function slowdownSpeed(
  u: number,
  speedTimesDuration: number,
  distance: number,
): number {
  return (
    speedTimesDuration * (1 - 4 * u + 3 * u * u) +
    distance * (6 * u - 6 * u * u)
  );
}

// ---------- Refresh recovery ----------

const PENDING_KEY = 'jackpot:pending-spin';

/** A spin request that was sent but whose result the player has not seen yet. */
export interface PendingSpin {
  key: string;
  bet: number;
  game: string;
}

export const pendingSpin = {
  save(p: PendingSpin) {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
  },
  load(): PendingSpin | null {
    try {
      const raw = sessionStorage.getItem(PENDING_KEY);
      const p = raw ? (JSON.parse(raw) as Partial<PendingSpin>) : null;
      return p &&
        typeof p.key === 'string' &&
        typeof p.bet === 'number' &&
        typeof p.game === 'string'
        ? (p as PendingSpin)
        : null;
    } catch {
      return null;
    }
  },
  clear() {
    sessionStorage.removeItem(PENDING_KEY);
  },
};
