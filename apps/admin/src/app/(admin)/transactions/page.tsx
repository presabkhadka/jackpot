'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  WALLET_TRANSACTION_TYPES,
  type WalletTransactionType,
} from '@jackpot/shared';
import { TablePager } from '@/components/admin/TablePager';
import { TableSearch } from '@/components/admin/TableSearch';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useClampPage, useTableUrlState } from '@/hooks/use-table-url-state';
import { api, keys, num, when } from '@/lib/api';

const TYPE_LABEL: Record<WalletTransactionType, string> = {
  SPIN_DEDUCTION: 'Bet',
  SPIN_REWARD: 'Win',
  PURCHASE: 'Purchase',
  PURCHASE_REVERSAL: 'Purchase reversed',
  ADMIN_ADJUSTMENT: 'Admin adjustment',
  INITIAL_CREDIT: 'Starting credit',
  DAILY_REWARD: 'Daily reward',
};
const ALL = 'all';

export default function TransactionsPage() {
  return (
    <Suspense>
      <Transactions />
    </Suspense>
  );
}

function Transactions() {
  const view = useTableUrlState();
  const typeParam = view.filter('type');
  const type = (WALLET_TRANSACTION_TYPES as readonly string[]).includes(
    typeParam,
  )
    ? typeParam
    : '';
  const ledger = useQuery({
    queryKey: keys.transactions(view.q, view.page, view.pageSize, type),
    queryFn: () => api.transactions(view.q, view.page, view.pageSize, type),
    placeholderData: keepPreviousData,
  });
  const data = ledger.data;
  const rows = data?.items ?? [];
  useClampPage(view.page, data?.pageCount, view.setPage);
  const filtered = !!(view.q || type);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transactions</CardTitle>
        <CardDescription>
          Every credit movement in every wallet, newest first: bets, wins,
          purchases and adjustments. Amounts are credits; the ledger can&apos;t
          be edited or deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-64 flex-1">
            <TableSearch
              value={view.text}
              onChange={view.setText}
              busy={
                view.pending || (ledger.isFetching && ledger.isPlaceholderData)
              }
              placeholder="Search player name or email"
              label="Search transactions"
            />
          </div>
          <Select
            value={type || ALL}
            onValueChange={(v) => view.setFilter('type', v === ALL ? '' : v)}
          >
            <SelectTrigger className="w-48" aria-label="Transaction type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All types</SelectItem>
              {WALLET_TRANSACTION_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {TYPE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {data && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {filtered ? 'Matching transactions' : 'All transactions'}: credits
            in{' '}
            <span className="font-medium text-emerald-600 dark:text-emerald-400">
              {data.creditsIn > 0 ? '+' : ''}
              {num(data.creditsIn)}
            </span>{' '}
            · credits out{' '}
            <span className="font-medium text-destructive">
              {data.creditsOut > 0 ? '−' : ''}
              {num(data.creditsOut)}
            </span>
          </p>
        )}

        <Table
          className={
            ledger.isPlaceholderData
              ? 'opacity-60 transition-opacity'
              : 'transition-opacity'
          }
        >
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Player</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Balance after</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {when(t.createdAt)}
                </TableCell>
                <TableCell className="font-medium">
                  <Link
                    className="hover:underline"
                    href={`/transactions?q=${encodeURIComponent(t.username)}`}
                  >
                    {t.username}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      t.type === 'PURCHASE'
                        ? 'default'
                        : t.type === 'PURCHASE_REVERSAL'
                          ? 'destructive'
                          : t.type === 'ADMIN_ADJUSTMENT'
                            ? 'outline'
                            : 'secondary'
                    }
                  >
                    {TYPE_LABEL[t.type]}
                  </Badge>
                </TableCell>
                <TableCell
                  className={`text-right font-medium tabular-nums ${t.amount < 0 ? 'text-destructive' : t.amount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}
                >
                  {t.amount > 0 ? '+' : ''}
                  {num(t.amount)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(t.balanceAfter)}
                </TableCell>
                <TableCell className="max-w-xs truncate text-xs text-muted-foreground">
                  {t.description ??
                    (t.referenceId ? (
                      <span className="font-mono">
                        {t.referenceId.slice(0, 8)}…
                      </span>
                    ) : (
                      '—'
                    ))}
                </TableCell>
              </TableRow>
            ))}
            {ledger.isSuccess && rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center text-muted-foreground"
                >
                  {filtered
                    ? 'No transactions match these filters.'
                    : 'No transactions yet.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {ledger.isError && (
          <p className="text-sm text-destructive">{ledger.error.message}</p>
        )}
        <TablePager
          data={data}
          noun={['transaction', 'transactions']}
          onPage={view.setPage}
          pageSize={view.pageSize}
          onPageSize={view.setPageSize}
        />
      </CardContent>
    </Card>
  );
}
