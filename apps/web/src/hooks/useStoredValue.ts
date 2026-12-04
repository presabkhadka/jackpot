'use client';

import { useCallback, useSyncExternalStore } from 'react';

const EVENT = 'jackpot:storage';

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/**
 * A localStorage-backed string, hydration-safe: the server render (and the
 * first client render) use `fallback`, then the stored value.
 */
export function useStoredValue(key: string, fallback: string | null = null) {
  const value = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key) ?? fallback,
    () => fallback,
  );
  const set = useCallback(
    (next: string) => {
      localStorage.setItem(key, next);
      window.dispatchEvent(new Event(EVENT));
    },
    [key],
  );
  return [value, set] as const;
}
