'use client';

import { useMemo } from 'react';
import {
  ChevronsLeft,
  ChevronsRight,
  Coins,
  Repeat,
  Square,
} from 'lucide-react';
import type { GameConfigurationDto } from '@jackpot/shared';
import { formatCredits } from '@/lib/format';
import { isBusy, type MachineState } from '@/lib/spin-machine';
import { CoinShower } from './CoinShower';
import { Reel } from './Reel';

interface Props {
  config: GameConfigurationDto | undefined;
  state: MachineState;
  bet: number;
  balance: number | undefined;
  onBetChange: (bet: number) => void;
  onSpin: () => void;
  onRetry: () => void;
  canRetry: boolean;
  auto: {
    active: boolean;
    remaining: number;
    total: number;
    onStart: () => void;
    onStop: () => void;
  };
  /** Opens the credit store; undefined when the store is closed. */
  onBuyCredits?: () => void;
}

/** Short caption for a rule: "7·7·7" for sevens, the symbol name for other 3-of-a-kinds, else a short pattern. */
const shortName = (pattern: string[]) => {
  const short = (p: string) =>
    p === 'SEVEN' ? '7' : p === 'ANY' ? '–' : p.slice(0, 4);
  if (pattern.every((p) => p === pattern[0]) && pattern[0] !== 'SEVEN')
    return pattern[0]!;
  return pattern.map(short).join('·');
};

const bulbRow = (n: number, size = 'h-2.5 w-2.5 sm:h-3 sm:w-3') =>
  Array.from({ length: n }, (_, i) => (
    <span key={i} className={`bulb ${size}`} />
  ));

/** Bulbs placed along the marquee arch (half-ellipse), deterministic so rendering stays pure. */
const ARCH_BULBS = Array.from({ length: 13 }, (_, i) => {
  const angle = Math.PI - (i / 12) * Math.PI;
  // Rounded: server and browser trig can differ in the last digits (hydration mismatch).
  const pct = (n: number) => `${n.toFixed(2)}%`;
  return {
    left: pct(50 + 47 * Math.cos(angle)),
    top: pct(96 - 90 * Math.sin(angle)),
  };
});

export function SlotMachine({
  config,
  state,
  bet,
  balance,
  onBetChange,
  onSpin,
  onRetry,
  canRetry,
  auto,
  onBuyCredits,
}: Props) {
  const busy = isBusy(state.phase);
  const won = state.phase === 'WINNING';
  const result = state.result;
  // Stable references, so a reel that isn't changing never re-renders mid-spin.
  const order = useMemo(() => config?.symbols.map((s) => s.id) ?? [], [config]);
  const names = useMemo(
    () => Object.fromEntries(config?.symbols.map((s) => [s.id, s.name]) ?? []),
    [config],
  );
  const minBet = config ? Math.min(...config.bets) : 1;
  const outOfCredits = balance !== undefined && balance < minBet;
  const cantAfford = balance !== undefined && balance < bet;
  const spinDisabled = !config || busy || cantAfford || auto.active;
  const autoDisabled = !config || busy || cantAfford;

  const bets = config?.bets ?? [bet];
  const betIndex = bets.indexOf(bet);
  const stepBet = (dir: -1 | 1) => {
    const next = bets[Math.min(bets.length - 1, Math.max(0, betIndex + dir))];
    if (next !== undefined) onBetChange(next);
  };

  const pullLever = () => {
    if (!spinDisabled) onSpin();
  };

  const topRule = [...(config?.paytable ?? [])].sort(
    (a, b) => b.multiplier - a.multiplier,
  )[0];
  const lockedCount = state.locked.filter(Boolean).length;
  // The last win stays lit until the next spin, including after a page refresh
  // (the restored spin shows at rest with phase IDLE).
  const showWin = won || (state.phase === 'IDLE' && !!result?.isWinner);
  const winningPattern =
    showWin && result?.winningRule
      ? config?.paytable.find((r) => r.id === result.winningRule!.id)?.pattern
      : undefined;
  const reelLit = (i: number) =>
    !!winningPattern && winningPattern[i] !== 'ANY';

  // ----- marquee + belly copy -----
  let status: { text: string; tone: string } = {
    text: 'READY TO SPIN',
    tone: 'text-[#9dff9a]',
  };
  let feedback: React.ReactNode = (
    <>
      Match symbols on the center line to win. Press SPIN
      <span className="hidden lg:inline"> or pull the lever</span>!
    </>
  );
  let needCredits = false;
  if (state.phase === 'SPINNING') {
    status = { text: 'REELS SPINNING…', tone: 'text-[#ffd9a0]' };
    feedback = 'Good luck! Watch the reels stop…';
  } else if (state.phase === 'REVEALING') {
    status = {
      text: lockedCount > 0 ? 'REELS STOPPING…' : 'REELS SPINNING…',
      tone: 'text-[#ffd9a0]',
    };
    feedback = 'Good luck! Watch the reels stop…';
  } else if (state.phase === 'WINNING' && result) {
    status = { text: 'WINNER!', tone: 'text-gold' };
    feedback = `${result.winningRule?.name ?? 'Winner'}! You won ${formatCredits(result.payoutAmount)} credits.`;
  } else if (state.phase === 'LOSING') {
    status = { text: 'NO MATCH · TRY AGAIN', tone: 'text-[#ffd9a0]/80' };
    feedback = 'No winning match on the center line. Spin again!';
  } else if (state.phase === 'ERROR' && state.error) {
    status = {
      text:
        state.error.code === 'INSUFFICIENT_CREDITS'
          ? 'LOW CREDITS'
          : 'MACHINE FAULT',
      tone: 'text-[#ff7a6e]',
    };
    feedback = state.error.message;
    needCredits = state.error.code === 'INSUFFICIENT_CREDITS';
  }
  if (!busy && state.phase !== 'ERROR' && outOfCredits) {
    status = {
      text: balance === 0 ? 'INSERT CREDITS' : 'OUT OF CREDITS',
      tone: 'text-[#ff7a6e]',
    };
    feedback = onBuyCredits
      ? 'Buy a credit pack to start spinning.'
      : "You're out of credits. The credit store is closed right now.";
    needCredits = true;
  } else if (!busy && state.phase !== 'ERROR' && cantAfford) {
    status = { text: 'LOWER YOUR BET', tone: 'text-[#ff7a6e]' };
    feedback =
      'Not enough credits for this bet. Lower your bet or buy more credits.';
    needCredits = true;
  }

  if (auto.active) {
    const spinNo = Math.min(
      auto.total,
      auto.total - auto.remaining + (busy ? 0 : 1),
    );
    status = {
      text: `AUTO SPIN ${spinNo}/${auto.total}`,
      tone: 'text-[#9dff9a]',
    };
    if (!won)
      feedback = `Auto spin: ${auto.remaining} spin${auto.remaining === 1 ? '' : 's'} left. Press STOP to end early.`;
  }

  return (
    <section
      className="flex flex-col items-center lg:col-span-8"
      aria-label="Fruit machine"
    >
      {won &&
        (result?.winningRule?.tier === 'BIG' ||
          result?.winningRule?.tier === 'JACKPOT') && (
          <CoinShower
            key={result.id}
            count={result.winningRule.tier === 'JACKPOT' ? 60 : 32}
          />
        )}
      <div className="relative flex w-full items-center justify-center lg:pr-16">
        <div
          className={`relative flex w-full max-w-[640px] flex-col items-center ${won ? 'bulbs-fast' : ''}`}
        >
          {/* Arched marquee */}
          <div className="gold-cabinet relative z-10 -mb-3 w-[88%] rounded-t-[50%_100%] px-2 pt-2 sm:-mb-4">
            <div className="arch-panel relative flex flex-col items-center rounded-t-[50%_100%] px-6 pb-4 pt-8 sm:pb-6 sm:pt-12">
              {ARCH_BULBS.map((pos, i) => (
                <span
                  key={i}
                  className="bulb absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 sm:h-3.5 sm:w-3.5"
                  style={pos}
                />
              ))}
              <span className="script-red -mb-1 -rotate-6 text-[24px] leading-none sm:-mb-3 sm:text-[40px]">
                Super
              </span>
              <span className="marquee-gold text-[38px] leading-none tracking-wide sm:text-[64px]">
                FRUITS
              </span>
              <span
                className={`mt-2 font-label text-label-sm ${status.tone}`}
                role="status"
                aria-live="polite"
              >
                {status.text}
              </span>
            </div>
          </div>

          {/* Cabinet body with bulb-lit sides */}
          <div
            className={`gold-cabinet relative w-full rounded-[22px] px-7 pb-4 pt-6 sm:px-10 sm:pb-5 sm:pt-8 ${won ? 'gold-cabinet-lit' : ''}`}
          >
            <div
              className="absolute inset-y-6 left-2 flex flex-col justify-between sm:left-3"
              aria-hidden="true"
            >
              {bulbRow(9)}
            </div>
            <div
              className="absolute inset-y-6 right-2 flex flex-col justify-between sm:right-3"
              aria-hidden="true"
            >
              {bulbRow(9)}
            </div>
            <div
              className="absolute inset-x-8 top-2 flex justify-between sm:top-2.5"
              aria-hidden="true"
            >
              {bulbRow(14, 'h-2 w-2 sm:h-2.5 sm:w-2.5')}
            </div>

            <div className="flex flex-col gap-3 sm:gap-4">
              {/* Reels */}
              <div className="relative rounded-xl bg-gradient-to-b from-[#fff1a8] via-[#d98a12] to-[#8a4a05] p-[5px] shadow-[0_6px_14px_rgba(60,25,0,0.6)]">
                <div className="reel-window grid grid-cols-3 gap-1.5 rounded-lg p-1.5 sm:gap-2 sm:p-2">
                  {state.reels.map((symbol, i) => (
                    <div
                      key={i}
                      className={`overflow-hidden rounded-md ${state.ready ? '' : 'invisible'} ${reelLit(i) ? 'reel-lit' : winningPattern ? 'reel-unlit' : ''}`}
                    >
                      <Reel
                        index={i}
                        order={order.length ? order : [symbol]}
                        names={names}
                        symbol={symbol}
                        spinning={!state.locked[i]}
                        animateStop={state.phase !== 'IDLE'}
                        highlight={reelLit(i)}
                      />
                    </div>
                  ))}
                </div>
                <Pointer side="left" />
                <Pointer side="right" />
              </div>

              {/* JACKPOT plate */}
              <div
                className="jackpot-plate flex items-center justify-center gap-3 rounded-lg px-3 py-2 sm:gap-5 sm:py-3"
                role="status"
                aria-live="polite"
              >
                <ChevronsRight
                  className="chevron h-6 w-6 shrink-0 text-gold sm:h-8 sm:w-8"
                  aria-hidden="true"
                />
                {showWin && result?.winningRule ? (
                  <span className="neon-gold flex flex-wrap items-baseline justify-center gap-x-3 text-center font-label text-label-lg sm:text-headline-md">
                    <span>
                      {result.winningRule.tier === 'JACKPOT'
                        ? 'JACKPOT!'
                        : result.winningRule.name.toUpperCase()}
                    </span>
                    <span className="text-[#9dff9a] [text-shadow:0_0_10px_rgb(80_255_120/0.7)]">
                      +{formatCredits(result.payoutAmount)} CR
                    </span>
                  </span>
                ) : (
                  <span className="neon-gold neon-flicker font-marquee text-[26px] leading-none tracking-[0.12em] sm:text-[40px]">
                    JACKPOT
                  </span>
                )}
                <ChevronsLeft
                  className="chevron h-6 w-6 shrink-0 text-gold sm:h-8 sm:w-8"
                  aria-hidden="true"
                />
              </div>
              {topRule && (
                <p className="-mt-2 text-center font-label text-[7px] tracking-wider text-[#5a2a00] sm:text-label-sm">
                  TOP PRIZE {shortName(topRule.pattern)} PAYS{' '}
                  {topRule.multiplier}X YOUR BET
                </p>
              )}

              {/* Control deck */}
              <div className="vegas-inset flex w-full flex-col items-stretch gap-3 rounded-xl p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none sm:justify-start">
                    <BetKey
                      label="Decrease bet"
                      disabled={busy || auto.active || betIndex <= 0}
                      onClick={() => stepBet(-1)}
                    >
                      −
                    </BetKey>
                    <Led
                      label={busy || auto.active ? 'LOCKED' : 'BET'}
                      value={`${formatCredits(bet)} CR`}
                    />
                    <BetKey
                      label="Increase bet"
                      disabled={
                        busy || auto.active || betIndex >= bets.length - 1
                      }
                      onClick={() => stepBet(1)}
                    >
                      +
                    </BetKey>
                  </div>

                  <div className="hidden sm:block">
                    <Led
                      label="CREDITS"
                      value={`${balance === undefined ? '–' : formatCredits(balance)} CR`}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={auto.active ? auto.onStop : auto.onStart}
                    disabled={!auto.active && autoDisabled}
                    aria-pressed={auto.active}
                    aria-label={
                      auto.active
                        ? `Stop auto spin, ${auto.remaining} spins left`
                        : `Auto spin ${auto.total} times at ${bet} credits each`
                    }
                    className={`mech-key flex h-16 shrink-0 flex-col items-center justify-center rounded-xl border px-3 text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold/60 disabled:cursor-not-allowed disabled:text-white/40 sm:h-20 sm:w-28 ${
                      auto.active
                        ? 'border-gold shadow-[0_0_16px_rgba(255,210,63,0.6)]'
                        : 'border-[#ffb3a8]'
                    }`}
                  >
                    {auto.active ? (
                      <>
                        <span className="flex items-center gap-1.5 font-label text-label-sm">
                          <Square
                            className="h-3 w-3 fill-current"
                            aria-hidden="true"
                          />
                          STOP
                        </span>
                        <span className="mt-1 font-mono text-mono-sm tabular-nums text-gold">
                          {auto.remaining} left
                        </span>
                      </>
                    ) : (
                      <>
                        <Repeat className="h-4 w-4" aria-hidden="true" />
                        <span className="mt-1 font-label text-label-sm">
                          AUTO ×{auto.total}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onSpin}
                    disabled={spinDisabled}
                    aria-label={`Spin for ${bet} credits`}
                    className={`flex h-16 min-w-0 flex-1 items-center justify-center gap-3 rounded-full border-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold/60 sm:h-20 sm:gap-4 ${
                      busy || auto.active
                        ? 'spin-dome-pressed cursor-not-allowed border-[#2a1206] text-white/80'
                        : `spin-dome border-casino-red text-[#5a1200] ${spinDisabled ? 'cursor-not-allowed opacity-50 grayscale-[40%]' : ''}`
                    }`}
                  >
                    {busy || auto.active ? (
                      <span className="font-label text-label-lg tracking-wider">
                        {auto.active ? 'AUTO' : 'SPINNING'}
                      </span>
                    ) : (
                      <>
                        <span className="font-label text-label-lg tracking-widest drop-shadow-[0_1px_0_rgba(255,255,255,0.6)] sm:text-headline-lg">
                          SPIN
                        </span>
                        <span className="rounded-full bg-[#2a1206] px-2.5 py-0.5 font-mono text-mono-sm tabular-nums text-gold">
                          {formatCredits(bet)} CR
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Belly glass: feedback */}
              <div className="vegas-inset flex w-full flex-col items-center justify-between gap-2 rounded-xl px-4 py-3 sm:flex-row sm:gap-4 sm:px-5">
                <div className="flex flex-col items-center gap-2 text-center sm:flex-row sm:gap-4 sm:text-left">
                  <span className="gold-text shrink-0 font-label text-label-sm">
                    PLAY TO WIN
                  </span>
                  <p
                    className="font-body text-body-md text-[#fff3dc]"
                    aria-live="polite"
                  >
                    {feedback}
                  </p>
                </div>
                {canRetry ? (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="mech-key inline-flex shrink-0 items-center gap-2 rounded-lg border border-[#ffb3a8] px-4 py-1.5 font-headline text-label-lg text-white"
                  >
                    Retry spin
                  </button>
                ) : (
                  needCredits &&
                  onBuyCredits && (
                    <button
                      type="button"
                      onClick={onBuyCredits}
                      className="spin-dome inline-flex shrink-0 items-center gap-2 rounded-full border-2 border-casino-red px-5 py-2 font-label text-label-sm text-[#5a1200]"
                    >
                      <Coins className="h-4 w-4" aria-hidden="true" />
                      BUY CREDITS
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          <CoinPile />
        </div>

        {/* Side pull lever (desktop) */}
        <button
          type="button"
          onClick={pullLever}
          disabled={spinDisabled}
          aria-label="Pull the lever to spin"
          className="group absolute right-0 top-1/2 hidden -translate-y-1/2 cursor-pointer flex-col items-center focus-visible:outline-none disabled:cursor-not-allowed lg:flex"
        >
          <div
            className={`lever-arm flex flex-col items-center ${busy ? 'lever-pulled' : ''}`}
          >
            <div className="lever-ball -mb-1 h-12 w-12 rounded-full border-2 border-[#5c070b] group-hover:scale-105 group-focus-visible:ring-4 group-focus-visible:ring-gold/60" />
            <div className="lever-rod h-44 w-3.5 rounded-t-sm border border-[#5c2a00]" />
          </div>
          <div className="gold-cabinet relative z-10 flex h-16 w-12 items-center justify-center rounded-r-xl">
            <div className="h-5 w-5 rounded-full border-2 border-[#5c2a00] bg-[#2a1206]" />
          </div>
        </button>
      </div>
    </section>
  );
}

/** Red arrow pointing at the win line, on the left or right edge of the reel window. */
function Pointer({ side }: { side: 'left' | 'right' }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-red absolute top-1/2 h-9 w-6 -translate-y-1/2 sm:h-12 sm:w-8 ${
        side === 'left'
          ? '-left-4 [clip-path:polygon(0_0,100%_50%,0_100%)] sm:-left-6'
          : '-right-4 [clip-path:polygon(100%_0,0_50%,100%_100%)] sm:-right-6'
      }`}
    />
  );
}

function Led({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-24 rounded-lg border border-[#ffd23f]/40 bg-black/70 px-3 py-1.5 text-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)]">
      <span className="block font-label text-label-sm text-[#ffb36b]">
        {label}
      </span>
      <span className="font-mono text-mono-md tabular-nums text-gold drop-shadow-[0_0_6px_rgba(255,210,63,0.7)]">
        {value}
      </span>
    </div>
  );
}

/** Decorative pile of gold coins spilling out under the cabinet. */
function CoinPile() {
  const stacks = [3, 5, 2, 6, 4, 7, 3, 5, 2, 4];
  return (
    <div
      className="pointer-events-none relative -mt-3 flex items-end justify-center gap-1 sm:gap-2"
      aria-hidden="true"
    >
      {stacks.map((h, i) => (
        <div
          key={i}
          className={`flex-col-reverse ${i % 3 === 0 ? 'hidden sm:flex' : 'flex'}`}
        >
          {Array.from({ length: h }, (_, j) => (
            <div
              key={j}
              className="-mt-2 h-3.5 w-9 rounded-[50%] border border-[#9a5a00] bg-gradient-to-b from-[#fff2a8] via-[#ffd23f] to-[#c98a12] shadow-[0_1px_0_#7a4500] sm:w-11"
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function BetKey({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="mech-key flex h-11 w-11 items-center justify-center rounded-lg border border-[#ffb3a8] font-mono text-headline-lg text-white hover:brightness-110 disabled:cursor-not-allowed disabled:border-[#6e4a32] disabled:text-white/40"
    >
      {children}
    </button>
  );
}
