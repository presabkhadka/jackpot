import { describe, expect, it } from 'vitest';
import type { SpinDto } from '@jackpot/shared';
import { ApiError } from './api';
import {
  autoSpinStep,
  initialMachine,
  lockDelays,
  machineReducer,
  neighbours,
  REEL_STOP_MS,
  slowdown,
  slowdownSpeed,
  planStop,
  REEL_SPEED,
  STOP_SYMBOLS,
  stopSchedule,
  winSoundFor,
  type MachineState,
} from './spin-machine';

const spin = (over: Partial<SpinDto> = {}): SpinDto => ({
  id: 's1',
  gameId: 'g',
  gameVersion: 1,
  status: 'COMPLETED',
  betAmount: 10,
  reels: ['SEVEN', 'SEVEN', 'SEVEN'],
  isWinner: true,
  multiplier: 200,
  winningRule: { id: 'SEVEN_3', name: 'Three sevens', tier: 'JACKPOT' },
  payoutAmount: 2000,
  balance: 2990,
  createdAt: '2026-12-04T00:00:00.000Z',
  ...over,
});

const run = (
  actions: Parameters<typeof machineReducer>[1][],
  from: MachineState = initialMachine(['A', 'B', 'C']),
) => actions.reduce(machineReducer, from);

describe('machineReducer', () => {
  it('walks IDLE → SPINNING → REVEALING → WINNING', () => {
    let s = run([{ type: 'START', balanceAfterBet: 990 }]);
    expect(s).toMatchObject({
      phase: 'SPINNING',
      locked: [false, false, false],
      balanceOverride: 990,
    });
    s = machineReducer(s, { type: 'RESULT', spin: spin() });
    expect(s.phase).toBe('REVEALING');
    // The payout stays hidden until the reels stop.
    expect(s.balanceOverride).toBe(990);
    s = machineReducer(s, { type: 'LOCK', index: 0 });
    expect(s.reels).toEqual(['SEVEN', 'B', 'C']);
    expect(s.locked).toEqual([true, false, false]);
    s = run(
      [
        { type: 'LOCK', index: 1 },
        { type: 'LOCK', index: 2 },
        { type: 'SETTLE' },
      ],
      s,
    );
    expect(s).toMatchObject({
      phase: 'WINNING',
      reels: ['SEVEN', 'SEVEN', 'SEVEN'],
      balanceOverride: null,
    });
  });

  it('settles a loss as LOSING', () => {
    const s = run([
      { type: 'START', balanceAfterBet: null },
      {
        type: 'RESULT',
        spin: spin({
          isWinner: false,
          multiplier: 0,
          payoutAmount: 0,
          winningRule: null,
          reels: ['A', 'B', 'C'],
        }),
      },
      { type: 'SETTLE' },
    ]);
    expect(s.phase).toBe('LOSING');
  });

  it('ignores a second START while busy (no double spin)', () => {
    const s1 = run([{ type: 'START', balanceAfterBet: 990 }]);
    expect(machineReducer(s1, { type: 'START', balanceAfterBet: 980 })).toBe(
      s1,
    );
  });

  it('ignores results that arrive when not spinning', () => {
    const idle = initialMachine(['A', 'B', 'C']);
    expect(machineReducer(idle, { type: 'RESULT', spin: spin() })).toBe(idle);
    expect(machineReducer(idle, { type: 'SETTLE' })).toBe(idle);
  });

  it('FAIL stops the reels on their previous symbols and keeps the error', () => {
    const error = new ApiError(
      422,
      'INSUFFICIENT_CREDITS',
      'Not enough credits',
    );
    const s = run([
      { type: 'START', balanceAfterBet: 0 },
      { type: 'FAIL', error },
    ]);
    expect(s).toMatchObject({
      phase: 'ERROR',
      reels: ['A', 'B', 'C'],
      locked: [true, true, true],
      balanceOverride: null,
      error,
    });
  });

  it('RESTORE shows the last spin at rest without celebrating', () => {
    const s = run([{ type: 'RESTORE', spin: spin() }]);
    expect(s).toMatchObject({
      phase: 'IDLE',
      reels: ['SEVEN', 'SEVEN', 'SEVEN'],
    });
  });
});

describe('lockDelays', () => {
  it('uses the configured stop times when the server answers quickly', () => {
    expect(lockDelays([1500, 2000, 2500], 200)).toEqual([1300, 1800, 2300]);
  });
  it('shifts the sequence (keeping gaps) when the server is slow', () => {
    expect(lockDelays([1500, 2000, 2500], 3000, 300)).toEqual([300, 800, 1300]);
  });
});

describe('neighbours', () => {
  it('wraps around the strip', () => {
    expect(neighbours(['A', 'B', 'C'], 'A')).toEqual(['C', 'B']);
    expect(neighbours(['A', 'B', 'C'], 'C')).toEqual(['B', 'A']);
  });
});

describe('ApiError.isRetryable', () => {
  it('retries only when the server may not have settled the spin', () => {
    expect(new ApiError(0, 'NETWORK_ERROR', '').isRetryable).toBe(true);
    expect(new ApiError(500, 'INTERNAL_ERROR', '').isRetryable).toBe(true);
    expect(new ApiError(429, 'RATE_LIMITED', '').isRetryable).toBe(true);
    expect(new ApiError(422, 'INSUFFICIENT_CREDITS', '').isRetryable).toBe(
      false,
    );
    expect(new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', '').isRetryable).toBe(
      false,
    );
  });
});

describe('autoSpinStep', () => {
  it('is idle when no auto spins are left', () => {
    expect(autoSpinStep('LOSING', 0, 100, 10)).toBe('idle');
  });
  it('waits while the reels are turning or the balance is unknown', () => {
    expect(autoSpinStep('SPINNING', 5, 100, 10)).toBe('wait');
    expect(autoSpinStep('REVEALING', 5, 100, 10)).toBe('wait');
    expect(autoSpinStep('LOSING', 5, undefined, 10)).toBe('wait');
  });
  it('spins again after a settled result when the bet is affordable', () => {
    expect(autoSpinStep('WINNING', 3, 100, 10)).toBe('spin');
    expect(autoSpinStep('IDLE', 10, 10, 10)).toBe('spin');
  });
  it('stops on an error or when credits run out', () => {
    expect(autoSpinStep('ERROR', 4, 100, 10)).toBe('stop');
    expect(autoSpinStep('LOSING', 4, 9, 10)).toBe('stop');
  });
});

describe('reel stop', () => {
  const n = 8;
  it('lands the target from any position after a near-constant distance', () => {
    for (const pos of [0, 3.4, 7.99, 17.9, 101.25]) {
      for (let target = 0; target < n; target++) {
        const { from, distance } = planStop(pos, target, n);
        expect(from - Math.floor(from)).toBeCloseTo(pos - Math.floor(pos), 9); // same cell alignment
        expect(distance).toBeGreaterThan(STOP_SYMBOLS - 1);
        expect(distance).toBeLessThanOrEqual(STOP_SYMBOLS);
        expect((from + distance) % n).toBeCloseTo(target, 9);
      }
    }
  });
  it('at full speed, every stop only slows down: no surges, no running backwards', () => {
    const vT = REEL_SPEED * (REEL_STOP_MS / 1000) * 0.84;
    for (const pos of [0, 0.01, 0.5, 0.99]) {
      const d = planStop(pos, 3, n).distance + 0.12;
      let prev = Infinity;
      for (let u = 0; u <= 1.0001; u += 0.01) {
        const v = slowdownSpeed(u, vT, d);
        expect(v).toBeGreaterThanOrEqual(-1e-9);
        expect(v).toBeLessThanOrEqual(prev + 1e-9);
        prev = v;
      }
      expect(slowdown(1, vT, d)).toBeCloseTo(d, 9);
    }
  });
});

describe('stopSchedule', () => {
  it('lands each reel at its stop time, starting the slowdown earlier', () => {
    expect(stopSchedule([1500, 2000, 2500])).toEqual([
      { lockAt: 1500 - REEL_STOP_MS, landAt: 1500 },
      { lockAt: 2000 - REEL_STOP_MS, landAt: 2000 },
      { lockAt: 2500 - REEL_STOP_MS, landAt: 2500 },
    ]);
  });
  it('never schedules in the past', () => {
    expect(stopSchedule([100], 560)).toEqual([{ lockAt: 0, landAt: 560 }]);
  });
});

describe('winSoundFor', () => {
  it('7-7-7 plays the jackpot sound', () =>
    expect(winSoundFor(['SEVEN', 'SEVEN', 'SEVEN'])).toBe('jackpot'));
  it('a prize on one reel plays the same sound as other wins', () =>
    expect(winSoundFor(['CHERRY', 'ANY', 'ANY'])).toBe('arcade'));
  it('every other win plays the arcade sound', () => {
    expect(winSoundFor(['CHERRY', 'CHERRY', 'ANY'])).toBe('arcade');
    expect(winSoundFor(['BELL', 'BELL', 'BELL'])).toBe('arcade');
    expect(winSoundFor(['SEVEN', 'SEVEN', 'ANY'])).toBe('arcade');
    expect(winSoundFor(undefined)).toBe('arcade');
  });
});
