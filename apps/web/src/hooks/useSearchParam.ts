'use client';

import { useCallback, useSyncExternalStore } from 'react';

const EVENT = 'jackpot:url';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/**
 * Reads one query parameter without a Suspense boundary (the pages are
 * prerendered; the server snapshot is always null). `clear()` removes it from
 * the address bar without a navigation.
 */
export function useSearchParam(name: string) {
  const value = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
  const clear = useCallback(
    (...alsoRemove: string[]) => {
      const url = new URL(window.location.href);
      for (const key of [name, ...alsoRemove]) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      window.dispatchEvent(new Event(EVENT));
    },
    [name],
  );
  return [value, clear] as const;
}
