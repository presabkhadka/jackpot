'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Coins, Lock, X } from 'lucide-react';
import type { CreditPackDto } from '@jackpot/shared';
import { api, ApiError, queryKeys } from '@/lib/api';
import { formatCredits, formatMoney } from '@/lib/format';
import { sound } from '@/lib/sound';

/**
 * Credit store. Picking a pack asks the API for a Stripe Checkout Session and
 * sends the browser to Stripe's hosted page. Card details never touch this app,
 * and credits are added by the server only when Stripe confirms the payment.
 */
export function BuyCreditsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useQuery({ queryKey: queryKeys.payments, queryFn: api.payments, enabled: open, staleTime: 60_000 });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !pending && onClose();
    document.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, pending]);

  if (!open) return null;

  async function buy(pack: CreditPackDto) {
    setError(null);
    setPending(pack.id);
    sound.press();
    try {
      const { url } = await api.checkout(pack.id);
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start checkout. Please try again.');
      sound.error();
      setPending(null);
    }
  }

  const packs = store.data?.packs ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="store-title"
        tabIndex={-1}
        className="gold-cabinet w-full max-w-2xl rounded-[22px] p-3 outline-none sm:p-4"
      >
        <div className="vegas-inset relative flex flex-col gap-4 rounded-2xl p-4 sm:p-6">
          <button
            type="button"
            onClick={onClose}
            disabled={!!pending}
            aria-label="Close the credit store"
            className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex flex-col items-center gap-1 text-center">
            <span className="script-red -mb-1 -rotate-3 text-[24px] leading-none">Top up</span>
            <h2 id="store-title" className="marquee-gold text-[30px] leading-none sm:text-[38px]">
              CREDITS
            </h2>
          </div>

          {store.isPending && <p className="text-center font-body text-body-md text-on-surface-variant">Opening the cashier…</p>}
          {store.isError && <p className="text-center font-body text-body-md text-error">The store couldn&apos;t be loaded. Try again in a moment.</p>}
          {store.data && !store.data.enabled && (
            <p className="text-center font-body text-body-md text-on-surface-variant">The credit store is closed right now.</p>
          )}

          {packs.length > 0 && (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {packs.map((pack) => {
                // Badges are set per pack in the admin panel.
                const badge = pack.badge;
                return (
                  <li key={pack.id}>
                    <button
                      type="button"
                      onClick={() => buy(pack)}
                      disabled={!!pending}
                      className="group relative flex h-full w-full flex-col items-center gap-2 rounded-xl border border-primary/40 bg-gradient-to-b from-[#5c1a12] to-[#2a0b06] px-2 pb-3 pt-5 text-center transition-transform duration-150 hover:-translate-y-0.5 hover:border-primary hover:shadow-[0_0_18px_rgba(255,210,63,0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-60"
                    >
                      {badge && (
                        <span className="absolute -top-2.5 rounded-full bg-casino-red px-2 py-0.5 font-label text-[8px] uppercase tracking-wider text-white shadow">
                          {badge}
                        </span>
                      )}
                      <Coins className="h-8 w-8 text-primary drop-shadow-[0_0_8px_rgba(255,210,63,0.6)]" aria-hidden="true" />
                      <span className="font-mono text-mono-lg tabular-nums text-primary">{formatCredits(pack.credits)}</span>
                      <span className="font-label text-[9px] tracking-wider text-on-surface-variant">{pack.name.toUpperCase()}</span>
                      <span className="spin-dome mt-1 w-full rounded-full border-2 border-casino-red py-1.5 font-label text-label-sm text-[#5a1200]">
                        {pending === pack.id ? '…' : formatMoney(pack.priceCents, pack.currency)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-error bg-error/10 px-3 py-2 text-center font-body text-body-md text-error">
              {error}
            </p>
          )}

          <div className="flex flex-col items-center gap-1 text-center">
            <p className="flex items-center gap-1.5 font-body text-body-md text-on-surface-variant">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Secure checkout by Stripe. You&apos;ll return here after paying.
            </p>
            <p className="max-w-md font-mono text-mono-sm text-on-surface-variant/80">
              Credits are for play in this arcade only. They have no cash value and can&apos;t be withdrawn, transferred or exchanged for prizes.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
