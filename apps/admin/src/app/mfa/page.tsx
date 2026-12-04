'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { KeyRound } from 'lucide-react';
import type { MfaSetupDto } from '@jackpot/shared';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, ApiError, keys } from '@/lib/api';

/**
 * Second step of an admin sign-in: the code from an authenticator app.
 * The first time, the admin sets the app up here (QR code, then a first code).
 */
export default function MfaPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: keys.mfa,
    queryFn: api.mfaStatus,
    retry: false,
  });

  const unauthenticated =
    status.error instanceof ApiError && status.error.status === 401;
  const done = status.data?.verified === true;
  useEffect(() => {
    if (unauthenticated) router.replace('/login');
    else if (done) router.replace('/');
  }, [unauthenticated, done, router]);

  async function signOut() {
    await api.logout().catch(() => undefined);
    queryClient.clear();
    router.replace('/login');
  }

  const onVerified = async () => {
    await queryClient.invalidateQueries({ queryKey: keys.mfa });
    router.replace('/');
  };

  let body: React.ReactNode;
  if (status.isPending || unauthenticated || done) {
    body = <Skeleton className="h-40 w-full" />;
  } else if (status.isError) {
    body = <ErrorText message={status.error.message} />;
  } else if (!status.data.required) {
    body = (
      <p className="text-sm text-muted-foreground">
        This account is not an admin.
      </p>
    );
  } else if (status.data.enrolled) {
    body = <CodeForm submit={api.mfaVerify} onDone={onVerified} />;
  } else {
    body = <Setup onDone={onVerified} />;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <KeyRound className="h-5 w-5" />
          </div>
          <CardTitle>Two-factor sign-in</CardTitle>
          <CardDescription>
            {status.data && !status.data.enrolled
              ? 'Admin accounts need an authenticator app (Google Authenticator, 1Password, Authy…).'
              : 'Enter the 6-digit code from your authenticator app.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {body}
          <Button variant="ghost" size="sm" onClick={signOut}>
            Sign out
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

function Setup({ onDone }: { onDone: () => void }) {
  const setup = useMutation({ mutationFn: api.mfaSetup });
  const [qr, setQr] = useState<string | null>(null);

  // One secret per visit to this page; it only takes effect once a code confirms it.
  // (The ref keeps React's dev double-run of effects from asking for two.)
  const started = useRef(false);
  const { mutate } = setup;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate();
  }, [mutate]);
  useEffect(() => {
    if (!setup.data) return;
    void QRCode.toDataURL(setup.data.otpauthUrl, {
      margin: 1,
      width: 200,
    }).then(setQr);
  }, [setup.data]);

  if (setup.isError) return <ErrorText message={setup.error.message} />;
  if (!setup.data || !qr) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="flex flex-col gap-4">
      <ol className="list-decimal space-y-1 pl-4 text-sm text-muted-foreground">
        <li>Scan this QR code with your authenticator app.</li>
        <li>Enter the 6-digit code it shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
      <img
        src={qr}
        alt="QR code for your authenticator app"
        className="mx-auto h-48 w-48 rounded-md border bg-white p-1"
      />
      <SecretText setup={setup.data} />
      <CodeForm submit={api.mfaEnable} onDone={onDone} label="Turn on" />
    </div>
  );
}

function SecretText({ setup }: { setup: MfaSetupDto }) {
  return (
    <p className="text-center text-xs text-muted-foreground">
      Can&apos;t scan? Enter this key:{' '}
      <code className="font-mono text-foreground">
        {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
      </code>
    </p>
  );
}

function CodeForm({
  submit,
  onDone,
  label = 'Verify',
}: {
  submit: (code: string) => Promise<void>;
  onDone: () => void;
  label?: string;
}) {
  const [code, setCode] = useState('');
  const send = useMutation({ mutationFn: submit, onSuccess: onDone });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send.mutate(code);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <div className="grid gap-2">
        <Label htmlFor="code">Code</Label>
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          placeholder="123456"
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="text-center font-mono text-lg tracking-widest"
        />
      </div>
      {send.isError && <ErrorText message={send.error.message} />}
      <Button type="submit" disabled={send.isPending}>
        {send.isPending ? 'Checking…' : label}
      </Button>
    </form>
  );
}

function ErrorText({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
