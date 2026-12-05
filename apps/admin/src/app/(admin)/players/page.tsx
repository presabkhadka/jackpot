'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import { TablePager } from '@/components/admin/TablePager';
import { TableSearch } from '@/components/admin/TableSearch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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

export default function PlayersPage() {
  return (
    <Suspense>
      <Players />
    </Suspense>
  );
}

function Players() {
  const view = useTableUrlState();
  const players = useQuery({
    queryKey: keys.players(view.q, view.page, view.pageSize),
    queryFn: () => api.players(view.q, view.page, view.pageSize),
    placeholderData: keepPreviousData,
  });
  const queryClient = useQueryClient();
  const unsuspend = useMutation({
    mutationFn: (p: { id: string; username: string }) => api.unsuspend(p.id),
    onSuccess: (_, p) => {
      toast.success(`${p.username} can play and buy credits again`);
      void queryClient.invalidateQueries({ queryKey: ['players'] });
    },
    onError: (e) => toast.error(e.message),
  });
  const data = players.data;
  const rows = data?.items ?? [];
  useClampPage(view.page, data?.pageCount, view.setPage);
  const q = view.q;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Players</CardTitle>
        <CardDescription>
          Accounts, balances and lifetime play. Net is the player&apos;s result:
          red means they lost that many credits to the machine, green means they
          are ahead. Admin roles are granted from the command line only.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <TableSearch
          value={view.text}
          onChange={view.setText}
          busy={
            view.pending || (players.isFetching && players.isPlaceholderData)
          }
          placeholder="Search name or email"
          label="Search players"
        />
        <Table
          className={
            players.isPlaceholderData
              ? 'opacity-60 transition-opacity'
              : 'transition-opacity'
          }
        >
          <TableHeader>
            <TableRow>
              <TableHead>Player</TableHead>
              <TableHead>Sign-in</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead className="text-right">Spins</TableHead>
              <TableHead className="text-right">Wagered</TableHead>
              <TableHead className="text-right">Won</TableHead>
              <TableHead className="text-right">Net</TableHead>
              <TableHead className="text-right">Purchases</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <div className="flex items-center gap-2 font-medium">
                    <Link
                      className="hover:underline"
                      href={`/transactions?q=${encodeURIComponent(p.username)}`}
                      title="View this player's transactions"
                    >
                      {p.username}
                    </Link>
                    {p.role === 'ADMIN' && <Badge>Admin</Badge>}
                    {p.suspendedAt && (
                      <Badge variant="destructive">Suspended</Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">{p.email}</div>
                  {p.suspendedAt && (
                    <div className="mt-1 flex max-w-xs flex-wrap items-center gap-2 text-xs text-destructive">
                      <span>
                        {p.suspendedReason ?? 'Suspended'} ·{' '}
                        {when(p.suspendedAt)}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-xs"
                        disabled={unsuspend.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Lift the suspension on ${p.username}? Credits already taken back stay taken.`,
                            )
                          )
                            unsuspend.mutate(p);
                        }}
                      >
                        Lift suspension
                      </Button>
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {p.google ? (
                    <Badge variant="secondary">Google</Badge>
                  ) : (
                    <Badge variant="outline">Password</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(p.balance)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(p.spins)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(p.wagered)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(p.won)}
                </TableCell>
                <TableCell
                  className={`text-right font-medium tabular-nums ${p.net < 0 ? 'text-destructive' : p.net > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}
                >
                  {p.net > 0 ? '+' : ''}
                  {num(p.net)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {num(p.purchases)}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {when(p.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <Button asChild size="sm" variant="outline">
                    <Link
                      href={`/credits?player=${encodeURIComponent(p.username)}`}
                    >
                      Give credits
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {players.isSuccess && rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={10}
                  className="text-center text-muted-foreground"
                >
                  {q ? `No players match “${q}”.` : 'No players yet.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {players.isError && (
          <p className="text-sm text-destructive">{players.error.message}</p>
        )}
        <TablePager
          data={data}
          noun={['player', 'players']}
          onPage={view.setPage}
          pageSize={view.pageSize}
          onPageSize={view.setPageSize}
        />
      </CardContent>
    </Card>
  );
}
