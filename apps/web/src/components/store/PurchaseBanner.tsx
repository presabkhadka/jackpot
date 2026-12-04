'use client';

import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, X, XCircle } from 'lucide-react';
import { useSearchParam } from '@/hooks/useSearchParam';
import { api, queryKeys } from '@/lib/api';
import { formatCredits } from '@/lib/format';
import { sound } from '@/lib/sound';

const POLL_MS = 1500;
const MAX_POLLS = 40;

/**
 * Shown after Stripe sends the player back (`/?purchase=<id>`). Polls the
 * purchase until the webhook has credited it, then refreshes the balance.
 */
export function PurchaseBanner() {
  const queryClient = useQueryClient();
  const [purchaseId, clear] = useSearchParam('purchase');
  const [cancelled] = useSearchParam('cancelled');
  const dismiss = () => clear('cancelled');

  const purchase = useQuery({
    queryKey: queryKeys.purchase(purchaseId ?? ''),
    queryFn: () => api.purchase(purchaseId!),
    enabled: !!purchaseId && !cancelled,
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' && q.state.dataUpdateCount < MAX_POLLS ? POLL_MS : false),
  });
  const status = purchase.data?.status;
  const polls = queryClient.getQueryState(queryKeys.purchase(purchaseId ?? ''))?.dataUpdateCount ?? 0;

  useEffect(() => {
    if (status !== 'COMPLETED') return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.wallet });
    void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    sound.win('arcade', 'MEDIUM');
  }, [status, queryClient]);

  if (!purchaseId) return null;

  let tone = 'border-primary/50';
  let icon = <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />;
  let text: string;
  if (cancelled) {
    tone = 'border-outline-variant';
    icon = <XCircle className="h-5 w-5 text-on-surface-variant" aria-hidden="true" />;
    text = 'Checkout cancelled. You were not charged.';
  } else if (purchase.isError) {
    tone = 'border-error';
    icon = <XCircle className="h-5 w-5 text-error" aria-hidden="true" />;
    text = "We couldn't find that purchase.";
  } else if (status === 'COMPLETED') {
    tone = 'border-success shadow-[0_0_24px_rgba(92,240,122,0.35)]';
    icon = <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />;
    text = `+${formatCredits(purchase.data!.credits)} credits added. Good luck!`;
  } else if (status === 'FAILED' || status === 'EXPIRED') {
    tone = 'border-error';
    icon = <XCircle className="h-5 w-5 text-error" aria-hidden="true" />;
    text = "That payment didn't go through, so no credits were added.";
  } else if (status === 'PENDING' && polls >= MAX_POLLS) {
    text = 'Your payment is still being confirmed. Credits will appear as soon as it clears.';
  } else {
    text = 'Payment received. Adding your credits…';
  }

  return (
    <div role="status" aria-live="polite" className={`panel mx-auto flex w-full max-w-3xl items-center gap-3 rounded-xl border px-4 py-3 ${tone}`}>
      {icon}
      <p className="flex-1 font-body text-body-md text-on-surface">{text}</p>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="rounded p-1 text-on-surface-variant hover:text-primary">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
