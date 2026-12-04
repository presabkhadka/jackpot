'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Paginated, SpinDto, WalletDto } from '@jackpot/shared';
import { ArcadeHeader } from '@/components/layout/ArcadeHeader';
import { BuyCreditsDialog } from '@/components/store/BuyCreditsDialog';
import { PurchaseBanner } from '@/components/store/PurchaseBanner';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useSlotMachine } from '@/hooks/useSlotMachine';
import { useStoredValue } from '@/hooks/useStoredValue';
import { api, GAME_SLUG, queryKeys } from '@/lib/api';
import { AUTO_SPIN_COUNT, autoSpinStep, isBusy } from '@/lib/spin-machine';
import { PayoutTable } from './PayoutTable';
import { PlayerStats } from './PlayerStats';
import { RecentSpins } from './RecentSpins';
import { SlotMachine } from './SlotMachine';

const BET_KEY = 'jackpot:bet';

export function GameScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const config = useQuery({
    queryKey: queryKeys.configuration(GAME_SLUG),
    queryFn: () => api.configuration(GAME_SLUG),
    staleTime: 5 * 60_000,
  });
  const wallet = useQuery({
    queryKey: queryKeys.wallet,
    queryFn: api.wallet,
    enabled: me.isSuccess,
  });
  const spins = useQuery({
    queryKey: queryKeys.spins,
    queryFn: () => api.spins(5),
    enabled: me.isSuccess,
  });
  const store = useQuery({
    queryKey: queryKeys.payments,
    queryFn: api.payments,
    staleTime: 5 * 60_000,
  });
  const [storeOpen, setStoreOpen] = useState(false);
  const openStore = store.data?.enabled ? () => setStoreOpen(true) : undefined;
  const stats = useQuery({
    queryKey: queryKeys.stats,
    queryFn: api.stats,
    enabled: me.isSuccess,
  });

  // The player's last bet is remembered; fall back to 10 (or the nearest allowed bet).
  const [storedBet, setStoredBet] = useStoredValue(BET_KEY);
  const bets = config.data?.bets ?? [];
  const currentBet = bets.includes(Number(storedBet))
    ? Number(storedBet)
    : (bets.find((b) => b >= 10) ?? bets[0] ?? 1);
  const changeBet = (b: number) => setStoredBet(String(b));

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    queryClient.clear();
    router.replace('/login');
  }, [queryClient, router]);

  const onSettled = useCallback(
    (spin: SpinDto) => {
      // Only now, after the reels stopped, reveal the new balance and history row.
      queryClient.setQueryData<WalletDto>(queryKeys.wallet, (w) =>
        w ? { ...w, balance: spin.balance } : w,
      );
      queryClient.setQueryData<Paginated<SpinDto>>(queryKeys.spins, (p) =>
        p
          ? {
              ...p,
              items: [spin, ...p.items.filter((s) => s.id !== spin.id)].slice(
                0,
                5,
              ),
            }
          : p,
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
    },
    [queryClient],
  );

  const machine = useSlotMachine({
    game: GAME_SLUG,
    config: config.data,
    lastSpin: spins.isSuccess
      ? (spins.data.items[0] ?? null)
      : spins.isError
        ? null
        : undefined,
    onSettled,
    onUnauthorized: logout,
  });

  const balance = machine.state.balanceOverride ?? wallet.data?.balance;
  const busy = isBusy(machine.state.phase);

  const spin = useCallback(
    () => machine.spin(currentBet, wallet.data?.balance),
    [machine, currentBet, wallet.data?.balance],
  );

  // Auto spin: plays up to AUTO_SPIN_COUNT ordinary spins back to back. Each one
  // is a normal server spin (own Idempotency-Key, own debit and reveal).
  const [autoRemaining, setAutoRemaining] = useState(0);
  const autoStep = autoSpinStep(
    machine.state.phase,
    autoRemaining,
    wallet.data?.balance,
    currentBet,
  );
  useEffect(() => {
    if (autoStep !== 'spin' && autoStep !== 'stop') return;
    // Let the player see the result first (a little longer after a win).
    const pause =
      autoStep === 'stop' ? 0 : machine.state.phase === 'WINNING' ? 1600 : 700;
    const t = window.setTimeout(() => {
      if (autoStep === 'stop') return setAutoRemaining(0);
      setAutoRemaining((n) => n - 1);
      spin();
    }, pause);
    return () => window.clearTimeout(t);
  }, [autoStep, machine.state.phase, spin]);
  const autoActive = autoRemaining > 0;
  // A spin (or an auto-spin run) in progress: confirm before the tab is closed or reloaded.
  useLeaveGuard(busy || autoActive);
  const startAuto = () => setAutoRemaining(AUTO_SPIN_COUNT);
  const stopAuto = () => setAutoRemaining(0);

  // Space bar spins, like the big button on a real cabinet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, button, [role="menu"]'))
        return;
      e.preventDefault();
      if (
        !busy &&
        !autoActive &&
        balance !== undefined &&
        balance >= currentBet
      )
        spin();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [spin, busy, autoActive, balance, currentBet]);

  // Unauthenticated (or the session expired): clear the stale cookie and go to login.
  useEffect(() => {
    if (me.isError) void logout();
  }, [me.isError, logout]);

  return (
    <div className="stage-bg flex min-h-screen flex-col">
      <ArcadeHeader
        username={me.data?.username}
        balance={balance}
        celebrating={machine.state.phase === 'WINNING'}
        onLogout={logout}
        onBuyCredits={openStore}
      />
      <BuyCreditsDialog open={storeOpen} onClose={() => setStoreOpen(false)} />

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-gutter-lg px-gutter-md py-gutter-md sm:gap-gutter-xl sm:px-gutter-lg sm:py-gutter-xl">
        <PurchaseBanner />
        <div className="grid grid-cols-1 items-start gap-gutter-lg sm:gap-gutter-xl lg:grid-cols-12">
          <SlotMachine
            config={config.data}
            state={machine.state}
            bet={currentBet}
            balance={balance}
            onBetChange={changeBet}
            onSpin={spin}
            onRetry={machine.retry}
            canRetry={machine.canRetry}
            auto={{
              active: autoActive,
              remaining: autoRemaining,
              total: AUTO_SPIN_COUNT,
              onStart: startAuto,
              onStop: stopAuto,
            }}
            onBuyCredits={openStore}
          />
          <aside className="lg:col-span-4">
            <PayoutTable
              config={config.data}
              activeRuleId={
                machine.state.phase === 'WINNING'
                  ? (machine.state.result?.winningRule?.id ?? null)
                  : null
              }
            />
          </aside>
        </div>

        <section className="grid grid-cols-1 items-start gap-gutter-lg sm:gap-gutter-xl lg:grid-cols-12">
          <PlayerStats stats={stats.data} />
          <RecentSpins spins={spins.data?.items} config={config.data} />
        </section>

        {config.isError && (
          <p
            role="alert"
            className="rounded border border-error bg-surface-container p-4 font-body text-body-md text-error"
          >
            The machine is offline (couldn&apos;t load the game). Make sure the
            API is running, then refresh.
          </p>
        )}
      </main>
    </div>
  );
}
