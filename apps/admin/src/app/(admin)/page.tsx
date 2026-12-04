'use client';

import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, keys, money, num, when } from '@/lib/api';

export default function OverviewPage() {
  const overview = useQuery({ queryKey: keys.overview, queryFn: api.overview, refetchInterval: 30_000 });
  const o = overview.data;
  const revenue = (rows: Array<{ currency: string; amountCents: number }> | undefined) =>
    rows?.length ? rows.map((r) => money(r.amountCents, r.currency)).join(' · ') : money(0, 'usd');

  const stats = o
    ? [
        { label: 'Revenue today', value: revenue(o.revenueToday), hint: `${o.revenueToday.reduce((n, r) => n + r.purchases, 0)} purchases` },
        { label: 'Revenue (all time)', value: revenue(o.revenue), hint: `${o.revenue.reduce((n, r) => n + r.purchases, 0)} purchases` },
        { label: 'Players', value: num(o.players), hint: `${num(o.playersToday)} new today` },
        { label: 'Spins today', value: num(o.spinsToday), hint: `${num(o.wageredToday)} wagered · ${num(o.paidOutToday)} paid out` },
        { label: 'Credits in circulation', value: num(o.creditsInCirculation), hint: 'Sum of all wallet balances' },
        {
          label: 'Hold today',
          value: o.wageredToday ? `${(((o.wageredToday - o.paidOutToday) / o.wageredToday) * 100).toFixed(1)}%` : '–',
          hint: 'Share of wagers kept by the house',
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {overview.isPending
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-28" />)
          : stats.map((s) => (
              <Card key={s.label}>
                <CardHeader>
                  <CardDescription>{s.label}</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">{s.value}</CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">{s.hint}</CardContent>
              </Card>
            ))}
      </div>
      {overview.isError && <p className="text-sm text-destructive">{overview.error.message}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Recent purchases</CardTitle>
          <CardDescription>Latest credit pack orders and their status.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Player</TableHead>
                <TableHead>Pack</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {o?.recentPurchases.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.username}</TableCell>
                  <TableCell>{p.packId}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(p.credits)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.priceCents, p.currency)}</TableCell>
                  <TableCell>
                    <Badge variant={p.status === 'COMPLETED' ? 'default' : p.status === 'PENDING' ? 'secondary' : 'outline'}>{p.status}</Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{when(p.createdAt)}</TableCell>
                </TableRow>
              ))}
              {o && o.recentPurchases.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No purchases yet.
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
