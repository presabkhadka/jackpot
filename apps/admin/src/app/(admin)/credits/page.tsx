'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Search, X } from 'lucide-react';
import { MAX_ADMIN_GRANT, type AdminPlayerDto } from '@jackpot/shared';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useDebounced } from '@/hooks/use-debounced';
import { api, keys, num, when } from '@/lib/api';

const QUICK_AMOUNTS = [100, 500, 1000, 5000];

export default function CreditsPage() {
  return (
    <Suspense>
      <GiveCredits />
    </Suspense>
  );
}

function GiveCredits() {
  const queryClient = useQueryClient();
  // ?player=<username> (from the Players page) pre-selects that player.
  const preset = useSearchParams().get('player') ?? '';
  const [search, setSearch] = useState(preset);
  const [player, setPlayer] = useState<AdminPlayerDto | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const q = useDebounced(search.trim(), 300);
  const matches = useQuery({
    queryKey: keys.players(q, 1, 8),
    queryFn: () => api.players(q, 1, 8),
    enabled: q.length > 0 && !player,
  });
  // The preset player is selected once the search finds them, until the admin clears it.
  const [presetDismissed, setPresetDismissed] = useState(false);
  const presetMatch =
    preset && !presetDismissed
      ? matches.data?.items.find((p) => p.username === preset)
      : undefined;
  const selected = player ?? presetMatch ?? null;

  const recent = useQuery({
    queryKey: keys.transactions('', 1, 10, 'ADMIN_ADJUSTMENT'),
    queryFn: () => api.transactions('', 1, 10, 'ADMIN_ADJUSTMENT'),
  });

  const value = Number(amount);
  const amountValid =
    Number.isInteger(value) && value > 0 && value <= MAX_ADMIN_GRANT;
  const reasonValid = reason.trim().length >= 3;

  const give = useMutation({
    mutationFn: () =>
      api.grantCredits(selected!.id, { amount: value, reason: reason.trim() }),
    onSuccess: (r) => {
      toast.success(
        `Gave ${num(r.amount)} credits to ${r.username}. New balance: ${num(r.balance)}`,
      );
      setPlayer(selected ? { ...selected, balance: r.balance } : null);
      setAmount('');
      setReason('');
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['players'] });
      void queryClient.invalidateQueries({ queryKey: keys.overview });
    },
    onError: (e) => toast.error(e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected || !amountValid || !reasonValid) return;
    give.mutate();
  }

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Give credits</CardTitle>
          <CardDescription>
            Free credits for a player (goodwill, testing, prizes). They are
            recorded in the transaction history and the audit log, and like all
            credits they can only be played, never cashed out.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid max-w-xl gap-5">
            <div className="grid gap-2">
              <Label htmlFor="player">Player</Label>
              {selected ? (
                <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      {selected.username}
                      {selected.suspendedAt && (
                        <Badge variant="destructive">Suspended</Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {selected.email} · balance {num(selected.balance)}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Choose another player"
                    onClick={() => {
                      setPlayer(null);
                      setPresetDismissed(true);
                    }}
                  >
                    <X />
                  </Button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="player"
                    placeholder="Search by username or email"
                    className="pl-8"
                    autoComplete="off"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {q && (
                    <ul className="mt-1 overflow-hidden rounded-md border">
                      {matches.data?.items.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            onClick={() => setPlayer(p)}
                            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span>
                              <span className="font-medium">{p.username}</span>{' '}
                              <span className="text-muted-foreground">
                                {p.email}
                              </span>
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {num(p.balance)} cr
                            </span>
                          </button>
                        </li>
                      ))}
                      {matches.isSuccess && matches.data.items.length === 0 && (
                        <li className="px-3 py-2 text-sm text-muted-foreground">
                          No players match “{q}”.
                        </li>
                      )}
                      {matches.isPending && (
                        <li className="px-3 py-2 text-sm text-muted-foreground">
                          Searching…
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="amount">Credits</Label>
              <Input
                id="amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_ADMIN_GRANT}
                step={1}
                placeholder="1000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                {QUICK_AMOUNTS.map((n) => (
                  <Button
                    key={n}
                    type="button"
                    size="sm"
                    variant={value === n ? 'default' : 'outline'}
                    onClick={() => setAmount(String(n))}
                  >
                    {num(n)}
                  </Button>
                ))}
              </div>
              {amount !== '' && !amountValid && (
                <p className="text-xs text-destructive">
                  A whole number from 1 to {num(MAX_ADMIN_GRANT)}.
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="reason">Reason</Label>
              <Input
                id="reason"
                maxLength={120}
                placeholder="e.g. Goodwill after the outage"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Shown in the player&apos;s transaction history and the audit
                log.
              </p>
            </div>

            <div>
              <Button
                type="submit"
                disabled={
                  !selected || !amountValid || !reasonValid || give.isPending
                }
              >
                <Check />
                {give.isPending
                  ? 'Giving…'
                  : selected && amountValid
                    ? `Give ${num(value)} credits to ${selected.username}`
                    : 'Give credits'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent grants</CardTitle>
          <CardDescription>
            The last 10 admin credit grants.{' '}
            <Link
              className="underline"
              href="/transactions?type=ADMIN_ADJUSTMENT"
            >
              See all
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Player</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead className="text-right">Balance after</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.data?.items.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-medium">{t.username}</TableCell>
                  <TableCell className="text-right text-emerald-600 tabular-nums dark:text-emerald-400">
                    {t.amount > 0 ? '+' : ''}
                    {num(t.amount)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {num(t.balanceAfter)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {t.description?.replace(/^Admin (grant|top-up): /, '') ??
                      '—'}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {when(t.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
              {recent.isSuccess && recent.data.items.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="text-center text-muted-foreground"
                  >
                    No credits given yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
