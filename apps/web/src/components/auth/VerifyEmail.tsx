'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, queryKeys } from '@/lib/api';
import { sound } from '@/lib/sound';
import { BellyGlass, CabinetFrame, FormError, Plaque } from './AuthCabinet';

/** Opened from the sign-up email: confirms the address, signs in, and goes to the machine. */
export function VerifyEmail() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const token = useSearchParams().get('token');
  const [error, setError] = useState<string | null>(token ? null : 'This link is missing its code. Open the link from the email again.');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    // The token is single-use: keep it out of the address bar and history once read.
    window.history.replaceState(null, '', '/verify-email');
    api.verifyEmail(token).then(
      (res) => {
        sound.press();
        queryClient.clear();
        queryClient.setQueryData(queryKeys.me, { ...res.user, balance: res.balance });
        router.replace('/');
      },
      (err: unknown) => setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.'),
    );
  }, [token, router, queryClient]);

  return (
    <CabinetFrame>
      <div className="vegas-inset flex flex-col gap-gutter-md rounded-2xl p-3">
        <Plaque title={error ? 'LINK NOT VALID' : 'CONFIRMING…'}>
          {error ? (
            <>
              <FormError message={error} />
              <p className="font-body text-body-md text-on-surface-variant">
                Log in with your email and password to get a new link, or use it if you already confirmed.
              </p>
            </>
          ) : (
            <p className="font-body text-body-md text-on-surface">Confirming your email and signing you in…</p>
          )}
        </Plaque>
      </div>
      <BellyGlass>
        <Link href="/login" className="font-body text-body-md font-bold text-primary underline-offset-4 hover:underline">
          Go to log in
        </Link>
      </BellyGlass>
    </CabinetFrame>
  );
}
