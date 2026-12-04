'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { GameConfigurationDto, SpinDto } from '@jackpot/shared';
import { api, ApiError } from '@/lib/api';
import { sound } from '@/lib/sound';
import {
  initialMachine,
  isBusy,
  lockDelays,
  machineReducer,
  pendingSpin,
  REEL_STOP_MS,
  stopSchedule,
  winSoundFor,
} from '@/lib/spin-machine';

interface Options {
  game: string;
  config: GameConfigurationDto | undefined;
  /** Latest settled spin from history, shown at rest after a page load. */
  lastSpin: SpinDto | null | undefined;
  /** Called once a result has been fully revealed (update caches here). */
  onSettled: (spin: SpinDto) => void;
  onUnauthorized: () => void;
}

/** Drives the cabinet: requests spins, keeps retries idempotent, and sequences the reveal. */
export function useSlotMachine({
  game,
  config,
  lastSpin,
  onSettled,
  onUnauthorized,
}: Options) {
  const [state, dispatch] = useReducer(
    machineReducer,
    ['CHERRY', 'BELL', 'SEVEN'],
    initialMachine,
  );
  const timers = useRef<number[]>([]);
  const inFlight = useRef(false);
  // Latest callbacks/config for timer callbacks, synced after each render.
  const callbacks = useRef({ onSettled, onUnauthorized });
  const configRef = useRef(config);
  useEffect(() => {
    callbacks.current = { onSettled, onUnauthorized };
    configRef.current = config;
  });

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };
  useEffect(
    () => () => {
      clearTimers();
      sound.stopSpin();
    },
    [],
  );

  const reveal = useCallback(
    (spin: SpinDto, elapsedMs: number, fast: boolean) => {
      dispatch({ type: 'RESULT', spin });
      const stops = configRef.current?.presentation.reelStopMs ?? [
        1500, 2000, 2500,
      ];
      // After a refresh, finish quickly: one reel after another.
      const delays = fast
        ? stops.map((_, i) => REEL_STOP_MS + 500 + i * 250)
        : lockDelays(stops, elapsedMs);
      // LOCK gives the reel its result and starts its slowdown; it lands REEL_STOP_MS later.
      const schedule = stopSchedule(delays);
      schedule.forEach(({ lockAt, landAt }, index) => {
        timers.current.push(
          window.setTimeout(() => dispatch({ type: 'LOCK', index }), lockAt),
        );
        timers.current.push(
          window.setTimeout(() => {
            sound.reelStop(index);
            if (index === schedule.length - 1) {
              sound.stopSpin();
              dispatch({ type: 'SETTLE' });
              if (spin.isWinner && spin.winningRule) {
                const rule = configRef.current?.paytable.find(
                  (r) => r.id === spin.winningRule!.id,
                );
                sound.win(winSoundFor(rule?.pattern), spin.winningRule.tier);
              } else sound.lose();
              pendingSpin.clear();
              inFlight.current = false;
              callbacks.current.onSettled(spin);
            }
          }, landAt),
        );
      });
    },
    [],
  );

  /** Sends (or re-sends) a spin. The same key always yields the same single result. */
  const send = useCallback(
    async (key: string, bet: number, fast: boolean) => {
      const started = performance.now();
      try {
        const spin = await api.spin(game, bet, key);
        reveal(spin, performance.now() - started, fast);
      } catch (e) {
        inFlight.current = false;
        sound.stopSpin();
        const error =
          e instanceof ApiError
            ? e
            : new ApiError(0, 'NETWORK_ERROR', 'Something went wrong');
        // Retryable: the server may or may not have settled it. Keep the key so a
        // retry (or a refresh) replays the same spin instead of paying twice.
        if (!error.isRetryable) pendingSpin.clear();
        dispatch({ type: 'FAIL', error });
        sound.error();
        if (error.status === 401) callbacks.current.onUnauthorized();
      }
    },
    [game, reveal],
  );

  const spin = useCallback(
    (bet: number, currentBalance: number | undefined) => {
      if (inFlight.current || isBusy(state.phase)) return;
      inFlight.current = true;
      clearTimers();
      const key = crypto.randomUUID();
      pendingSpin.save({ key, bet, game });
      dispatch({
        type: 'START',
        balanceAfterBet:
          currentBalance === undefined ? null : currentBalance - bet,
      });
      sound.startSpin();
      void send(key, bet, false);
    },
    [game, send, state.phase],
  );

  /** Retry after a retryable error, reusing the original Idempotency-Key. */
  const retry = useCallback(() => {
    const pending = pendingSpin.load();
    if (!pending || inFlight.current) return;
    inFlight.current = true;
    dispatch({ type: 'START', balanceAfterBet: null });
    sound.startSpin();
    void send(pending.key, pending.bet, false);
  }, [send]);

  // After a refresh: finish an interrupted spin (same key, so it is never paid
  // twice), otherwise show the last settled spin at rest.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current || !config || lastSpin === undefined) return;
    recovered.current = true;
    const pending = pendingSpin.load();
    if (pending && pending.game === game) {
      inFlight.current = true;
      dispatch({ type: 'START', balanceAfterBet: null });
      void send(pending.key, pending.bet, true);
    } else if (lastSpin) {
      dispatch({ type: 'RESTORE', spin: lastSpin });
    } else {
      const ids = config.symbols.map((s) => s.id);
      dispatch({
        type: 'RESET_REELS',
        reels: [ids.at(-1)!, ids.at(-2) ?? ids[0]!, ids[0]!].slice(
          0,
          config.reelCount,
        ),
      });
    }
  }, [config, game, lastSpin, send]);

  return {
    state,
    spin,
    retry,
    canRetry:
      state.phase === 'ERROR' &&
      !!state.error?.isRetryable &&
      !!pendingSpin.load(),
  };
}
