'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { loginSchema, registerSchema } from '@jackpot/shared';
import { BrandMark, FruitSymbol } from '@/components/game/Symbol';
import { api, ApiError, googleSignInUrl, queryKeys } from '@/lib/api';
import { useSearchParam } from '@/hooks/useSearchParam';
import { sound } from '@/lib/sound';

type Mode = 'login' | 'register';

/** Messages for `/login?error=` set by the Google callback. */
const OAUTH_ERRORS: Record<string, string> = {
  oauth_email_in_use:
    'That Google email already has a password account here. Log in with your email and password instead.',
  oauth_unverified_email: 'Your Google email address is not verified yet. Verify it with Google, then try again.',
  oauth_failed: "Google sign-in didn't complete. Please try again.",
};
type Fields = { username: string; email: string; password: string };
type FieldErrors = Partial<Record<keyof Fields, string>>;

const COPY = {
  login: { plaque: 'PLAYER LOGIN', button: 'INSERT COIN', alt: "New here?", altLink: 'Create a player account', altHref: '/register' },
  register: { plaque: 'NEW PLAYER', button: 'START PLAYING', alt: 'Already have an account?', altLink: 'Log in', altHref: '/login' },
} as const;

/** Login / registration styled as the cabinet's marquee and control deck. */
export function AuthCabinet({ mode }: { mode: Mode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<Fields>({ username: '', email: '', password: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Sign-up done: the confirmation link was sent here. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  /** Login refused because this email isn't confirmed yet. */
  const [unverified, setUnverified] = useState<string | null>(null);
  const copy = COPY[mode];
  const providers = useQuery({ queryKey: queryKeys.providers, queryFn: api.providers, staleTime: 5 * 60_000 });
  const [oauthError, clearOauthError] = useSearchParam('error');
  const oauthMessage = oauthError ? (OAUTH_ERRORS[oauthError] ?? OAUTH_ERRORS.oauth_failed) : null;

  // Already logged in? Go straight to the machine.
  useEffect(() => {
    let cancelled = false;
    api.me().then(
      () => !cancelled && router.replace('/'),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [router]);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setFields((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setUnverified(null);
    const schema = mode === 'login' ? loginSchema : registerSchema;
    const input = mode === 'login' ? { email: fields.email, password: fields.password } : fields;
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      const fe: FieldErrors = {};
      for (const issue of parsed.error.issues) fe[issue.path[0] as keyof Fields] ??= friendly(issue.path[0] as keyof Fields, issue.message);
      setErrors(fe);
      return;
    }

    setSubmitting(true);
    sound.press();
    try {
      if (mode === 'register') {
        const res = await api.register(parsed.data as never);
        setSentTo(res.email);
        setSubmitting(false);
        return;
      }
      const res = await api.login(parsed.data as never);
      queryClient.clear();
      queryClient.setQueryData(queryKeys.me, { ...res.user, balance: res.balance });
      router.replace('/');
    } catch (err) {
      const e = err instanceof ApiError ? err : null;
      if (e?.code === 'EMAIL_TAKEN') setErrors({ email: e.message });
      else if (e?.code === 'USERNAME_TAKEN') setErrors({ username: e.message });
      else if (e?.code === 'EMAIL_NOT_VERIFIED') {
        setFormError(e.message);
        setUnverified(fields.email.trim().toLowerCase());
      }
      else if (e?.code === 'VALIDATION_FAILED' && Array.isArray(e.details)) {
        const fe: FieldErrors = {};
        for (const d of e.details as Array<{ path: string; message: string }>) fe[d.path as keyof Fields] ??= d.message;
        setErrors(fe);
      } else setFormError(e?.message ?? 'Something went wrong. Try again.');
      sound.error();
      setSubmitting(false);
    }
  }

  return (
    <CabinetFrame>
      {oauthMessage && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-error bg-[#2a0b06] px-4 py-3">
          <p className="flex-1 font-body text-body-md text-[#ffb3a8]">{oauthMessage}</p>
          <button type="button" onClick={() => clearOauthError()} aria-label="Dismiss" className="font-body text-label-lg text-on-surface-variant hover:text-primary">
            ×
          </button>
        </div>
      )}

      {sentTo ? (
        <CheckEmail email={sentTo} onBack={() => setSentTo(null)} />
      ) : (
        <>
          {providers.data?.google && (
            <div className="vegas-inset flex flex-col gap-3 rounded-2xl p-3">
              <a
                href={googleSignInUrl('/')}
                onClick={() => sound.press()}
                className="flex h-12 w-full items-center justify-center gap-3 rounded-full border-2 border-[#dadce0] bg-white font-body text-label-lg font-semibold text-[#1f1f1f] shadow-[0_3px_0_#9a9a9a] transition-transform active:translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/60"
              >
                <GoogleG />
                Continue with Google
              </a>
              <div className="flex items-center gap-3" aria-hidden="true">
                <span className="h-px flex-1 bg-outline-variant" />
                <span className="font-label text-[9px] text-on-surface-variant">OR USE EMAIL</span>
                <span className="h-px flex-1 bg-outline-variant" />
              </div>
            </div>
          )}

          {/* Control deck form */}
          <form onSubmit={submit} noValidate className="vegas-inset flex flex-col gap-gutter-md rounded-2xl p-3">
            <Plaque title={copy.plaque}>
              {mode === 'register' && (
                <Field label="Player name" name="username" autoComplete="username" value={fields.username} onChange={set('username')} error={errors.username} hint="3–20 letters, numbers or _" />
              )}
              <Field label="Email" name="email" type="email" autoComplete="email" value={fields.email} onChange={set('email')} error={errors.email} />
              <Field
                label="Password"
                name="password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={fields.password}
                onChange={set('password')}
                error={errors.password}
                hint={mode === 'register' ? 'At least 8 characters' : undefined}
              />
              {mode === 'login' && (
                <Link href="/forgot-password" className="-mt-2 self-end font-body text-body-md text-on-surface-variant underline-offset-4 hover:text-primary hover:underline">
                  Forgot password?
                </Link>
              )}
              {formError && <FormError message={formError} />}
              {unverified && <ResendLink email={unverified} />}
            </Plaque>
            <DomeButton disabled={submitting}>{submitting ? 'LOADING…' : copy.button}</DomeButton>
          </form>
        </>
      )}

      {/* Belly glass */}
      <BellyGlass>
        <p className="font-body text-body-md text-on-surface-variant">
          {copy.alt}{' '}
          <Link href={copy.altHref} className="font-bold text-primary underline-offset-4 hover:underline">
            {copy.altLink}
          </Link>
        </p>
        {mode === 'register' && !sentTo && <p className="font-mono text-mono-sm text-on-surface-variant">Pick up a credit pack after signing up to start spinning.</p>}
      </BellyGlass>
    </CabinetFrame>
  );
}

/** The gold cabinet with its bulb marquee, shared by every sign-in screen. */
export function CabinetFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="stage-bg flex min-h-screen items-center justify-center px-gutter-md py-gutter-xl">
      <div className="flex w-full max-w-md flex-col items-center">
        <div className="gold-cabinet w-full rounded-[24px] p-3 sm:p-4">
          <div className="flex flex-col gap-gutter-md">
            {/* Marquee */}
            <div className="vegas-inset flex flex-col items-center gap-gutter-sm rounded-2xl px-4 py-4">
              <div className="flex w-full justify-between" aria-hidden="true">
                {Array.from({ length: 12 }, (_, i) => (
                  <span key={i} className="bulb h-2 w-2" />
                ))}
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded border border-primary bg-surface-container-lowest">
                <BrandMark />
              </div>
              <span className="script-red -mb-2 -rotate-6 text-[28px] leading-none">Super</span>
              <h1 className="marquee-gold text-center text-[40px] leading-none">FRUITS</h1>
              <span className="font-mono text-mono-sm tracking-wide text-on-surface-variant">CLASSIC ARCADE EDITION</span>
              <div className="mt-1 flex items-center gap-2" aria-hidden="true">
                {['CHERRY', 'BELL', 'SEVEN', 'LEMON', 'GRAPE'].map((s) => (
                  <div key={s} className="tile flex h-11 w-11 items-center justify-center rounded-lg"><FruitSymbol id={s} className="h-8 w-8" /></div>
                ))}
              </div>
            </div>
            {children}
          </div>
        </div>

        <p className="mt-gutter-lg max-w-sm text-center font-body text-body-md text-on-surface-variant">
          Credits are for play only: no cash value, no withdrawals, no prizes. 18+.
        </p>
      </div>
    </main>
  );
}

/** The dark screen inside the control deck, with a small heading. */
export function Plaque({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-gutter-md rounded border border-outline-variant bg-surface-container-lowest p-4">
      <h2 className="font-label text-label-sm text-primary">{title}</h2>
      {children}
    </div>
  );
}

export function DomeButton({ disabled, children, type = 'submit', onClick }: { disabled?: boolean; children: React.ReactNode; type?: 'submit' | 'button'; onClick?: () => void }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="spin-dome flex h-14 w-full items-center justify-center rounded-full border-4 border-casino-red text-[#5a1200] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-70"
    >
      <span className="font-label text-label-lg tracking-widest">{children}</span>
    </button>
  );
}

export function BellyGlass({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-1 rounded border-2 border-secondary bg-surface-container px-4 py-3 text-center">{children}</div>;
}

export function FormError({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-sm border border-error bg-error/10 px-3 py-2 font-body text-body-md text-error">
      {message}
    </p>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-sm border border-primary/60 bg-primary/10 px-3 py-2 font-body text-body-md text-on-surface">{children}</div>;
}

/** After sign-up: the link is on its way. */
function CheckEmail({ email, onBack }: { email: string; onBack: () => void }) {
  return (
    <div className="vegas-inset flex flex-col gap-gutter-md rounded-2xl p-3">
      <Plaque title="CHECK YOUR EMAIL">
        <p className="font-body text-body-md text-on-surface">
          We sent a link to <strong className="break-all text-primary">{email}</strong>. Open it to finish creating your account. It expires in 24 hours.
        </p>
        <p className="font-body text-body-md text-on-surface-variant">Nothing there? Check your spam folder.</p>
        <ResendLink email={email} />
        <button type="button" onClick={onBack} className="self-start font-body text-body-md text-on-surface-variant underline-offset-4 hover:text-primary hover:underline">
          Wrong email? Start again
        </button>
      </Plaque>
    </div>
  );
}

/** "Send the link again", with a one-minute cooldown (the API sends at most one a minute anyway). */
export function ResendLink({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  async function resend() {
    setState('sending');
    try {
      await api.resendVerification(email);
      setState('sent');
      window.setTimeout(() => setState('idle'), 60_000);
    } catch {
      setState('error');
    }
  }
  if (state === 'sent') return <Notice>Sent. Check your inbox for the newest link.</Notice>;
  return (
    <button
      type="button"
      onClick={resend}
      disabled={state === 'sending'}
      className="self-start font-body text-body-md font-bold text-primary underline-offset-4 hover:underline disabled:opacity-60"
    >
      {state === 'sending' ? 'Sending…' : state === 'error' ? "Couldn't send. Try again" : 'Send the confirmation link again'}
    </button>
  );
}

function friendly(field: keyof Fields, message: string) {
  if (field === 'email') return 'Enter a valid email address';
  if (field === 'password') return message.includes('8') ? 'Password must be at least 8 characters' : 'Enter your password';
  if (field === 'username') return message.includes('letters') ? 'Use letters, numbers and underscores only' : 'Player name must be 3–20 characters';
  return message;
}

export function Field({
  label,
  error,
  hint,
  ...input
}: { label: string; error?: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `field-${input.name}`;
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-body text-label-lg text-on-surface">
        {label}
      </label>
      <input
        id={id}
        {...input}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        className={`h-11 rounded border bg-surface-container px-3 font-mono text-mono-md text-on-surface outline-none transition-colors duration-150 placeholder:text-outline focus:border-primary focus:ring-1 focus:ring-primary ${
          error ? 'border-error' : 'border-outline-variant'
        }`}
      />
      {error ? (
        <p id={`${id}-error`} className="font-body text-body-md text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="font-mono text-mono-sm text-on-surface-variant">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Google's "G" mark (brand colours), per Google's sign-in button guidelines. */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
