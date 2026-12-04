'use client';

import { useEffect, useRef, useState } from 'react';
import { formatCredits } from '@/lib/format';

/** Credit readout that counts up on wins (like a payout meter) and drops instantly on bets. */
export function CreditCounter({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    from.current = value;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (value <= start || reduced) {
      setShown(value);
      return;
    }
    const duration = Math.min(1500, 300 + (value - start) * 2);
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      setShown(Math.round(start + (value - start) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={`tabular-nums ${className ?? ''}`}>{formatCredits(shown)}</span>;
}
