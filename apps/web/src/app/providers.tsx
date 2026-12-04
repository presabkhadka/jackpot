'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStoredValue } from '@/hooks/useStoredValue';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api';
import { sound } from '@/lib/sound';

const SOUND_KEY = 'jackpot:sound';
const SoundContext = createContext<{ enabled: boolean; toggle: () => void }>({ enabled: true, toggle: () => {} });
export const useSound = () => useContext(SoundContext);

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Don't hammer the API on client errors (401, 404...); retry transient ones.
            retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  const [stored, setStored] = useStoredValue(SOUND_KEY, 'on');
  const soundOn = stored !== 'off';
  // Keep the (non-React) sound engine in sync with the preference.
  useEffect(() => {
    sound.enabled = soundOn;
    if (!soundOn) sound.stopSpin();
  }, [soundOn]);
  const toggle = useCallback(() => {
    const next = !soundOn;
    sound.enabled = next;
    setStored(next ? 'on' : 'off');
    if (next) sound.press();
  }, [soundOn, setStored]);

  return (
    <QueryClientProvider client={queryClient}>
      <SoundContext value={{ enabled: soundOn, toggle }}>{children}</SoundContext>
    </QueryClientProvider>
  );
}
