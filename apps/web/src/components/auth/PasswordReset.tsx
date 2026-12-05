'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { emailOnlySchema } from '@jackpot/shared';
import { api, ApiError, queryKeys } from '@/lib/api';
import { sound } from '@/lib/sound';
import { BellyGlass, CabinetFrame, DomeButton, Field, FormError, Notice, Plaque } from './AuthCabinet';

function BackToLogin() {
  return (
    <BellyGlass>
      <p className="font-body text-body-md text-on-surface-variant">
        Remembered it?{' '}
        <Link href="/login" className="font-bold text-primary underline-offset-4 hover:underline">
          Log in
        </Link>
      </p>
    </BellyGlass>
  );
}

/** Step 1: ask for a reset link by email. */
export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = emailOnlySchema.safeParse({ email });
    if (!parsed.success) return setError('Enter a valid email address');
    setError(null);
    setSubmitting(true);
    sound.press();
    try {
      await api.forgotPassword(parsed.data.email);
      setSentTo(parsed.data.email);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      sound.error();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <CabinetFrame>
      <form onSubmit={submit} noValidate className="vegas-inset flex flex-col gap-gutter-md rounded-2xl p-3">
        <Plaque title="FORGOT PASSWORD">
          {sentTo ? (
            <>
              <Notice>
                If <strong className="break-all text-primary">{sentTo}</strong> has an account, we&apos;ve sent it a link to choose a new
                password. It expires in 1 hour.
              </Notice>
              <p className="font-body text-body-md text-on-surface-variant">Nothing there? Check your spam folder, or try again in a minute.</p>
              <button
                type="button"
                onClick={() => setSentTo(null)}
                className="self-start font-body text-body-md text-on-surface-variant underline-offset-4 hover:text-primary hover:underline"
              >
                Use a different email
              </button>
            </>
          ) : (
            <>
              <p className="font-body text-body-md text-on-surface-variant">Enter the email you signed up with and we&apos;ll send you a link to choose a new password.</p>
              <Field label="Email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error ?? undefined} />
            </>
          )}
        </Plaque>
        {!sentTo && <DomeButton disabled={submitting}>{submitting ? 'SENDING…' : 'SEND LINK'}</DomeButton>}
      </form>
      <BackToLogin />
    </CabinetFrame>
  );
}

/** Step 2: opened from the email; choose the new password, then straight into the machine. */
export function ResetPassword() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // The token is single-use: kept from the first render, then removed from the address bar and history.
  const tokenInUrl = useSearchParams().get('token');
  const [linkToken] = useState(tokenInUrl);
  useEffect(() => {
    if (tokenInUrl) window.history.replaceState(null, '', '/reset-password');
  }, [tokenInUrl]);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<string | null>(linkToken ? null : 'This link is missing its code. Open the link from the email again.');
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!linkToken) return;
    const next: typeof errors = {};
    if (password.length < 8) next.password = 'Password must be at least 8 characters';
    if (confirm !== password) next.confirm = "The passwords don't match";
    setErrors(next);
    if (next.password || next.confirm) return;

    setSubmitting(true);
    setFormError(null);
    sound.press();
    try {
      const res = await api.resetPassword(linkToken, password);
      queryClient.clear();
      queryClient.setQueryData(queryKeys.me, { ...res.user, balance: res.balance });
      router.replace('/');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      sound.error();
      setSubmitting(false);
    }
  }

  return (
    <CabinetFrame>
      <form onSubmit={submit} noValidate className="vegas-inset flex flex-col gap-gutter-md rounded-2xl p-3">
        <Plaque title="NEW PASSWORD">
          <p className="font-body text-body-md text-on-surface-variant">Choose a new password. This signs you out on every other device.</p>
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={errors.password}
            hint="At least 8 characters"
          />
          <Field label="Repeat it" name="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
          {formError && (
            <>
              <FormError message={formError} />
              <Link href="/forgot-password" className="self-start font-body text-body-md font-bold text-primary underline-offset-4 hover:underline">
                Get a new link
              </Link>
            </>
          )}
        </Plaque>
        <DomeButton disabled={submitting || !linkToken}>{submitting ? 'SAVING…' : 'SAVE & PLAY'}</DomeButton>
      </form>
      <BackToLogin />
    </CabinetFrame>
  );
}
