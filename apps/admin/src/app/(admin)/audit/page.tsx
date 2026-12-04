'use client';

import { Suspense } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useClampPage, useTableUrlState } from '@/hooks/use-table-url-state';
import { api, keys, when } from '@/lib/api';

/** Top-level keys whose values differ between before and after. */
function changedKeys(before: unknown, after: unknown): string[] {
  if (
    !before ||
    !after ||
    typeof before !== 'object' ||
    typeof after !== 'object'
  )
    return [];
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]),
  );
}

export default function AuditPage() {
  return (
    <Suspense>
      <AuditLog />
    </Suspense>
  );
}

function AuditLog() {
  const view = useTableUrlState();
  const audit = useQuery({
    queryKey: keys.audit(view.q, view.page, view.pageSize),
    queryFn: () => api.audit(view.q, view.page, view.pageSize),
    placeholderData: keepPreviousData,
  });
  const data = audit.data;
  const rows = data?.items ?? [];
  useClampPage(view.page, data?.pageCount, view.setPage);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit log</CardTitle>
        <CardDescription>
          Every admin change, newest first. Entries can&apos;t be edited or
          deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <TableSearch
          value={view.text}
          onChange={view.setText}
          busy={view.pending || (audit.isFetching && audit.isPlaceholderData)}
          placeholder="Search admin, action or target"
          label="Search audit log"
        />
        <Table
          className={
            audit.isPlaceholderData
              ? 'opacity-60 transition-opacity'
              : 'transition-opacity'
          }
        >
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Change</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e) => {
              const changed = changedKeys(e.before, e.after);
              return (
                <TableRow key={e.id} className="align-top">
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {when(e.createdAt)}
                  </TableCell>
                  <TableCell className="font-medium">{e.admin}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="font-mono">
                      {e.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {e.entityType}
                    {e.entityId ? ` · ${e.entityId}` : ''}
                  </TableCell>
                  <TableCell className="max-w-md">
                    {changed.length > 0 && (
                      <p className="mb-1 text-xs text-muted-foreground">
                        Changed: {changed.join(', ')}
                      </p>
                    )}
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">
                        Details
                      </summary>
                      <pre className="mt-2 max-h-64 overflow-auto rounded bg-muted p-2 text-[11px]">
                        {JSON.stringify(
                          { before: e.before, after: e.after },
                          null,
                          2,
                        )}
                      </pre>
                    </details>
                  </TableCell>
                </TableRow>
              );
            })}
            {audit.isSuccess && rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="text-center text-muted-foreground"
                >
                  {view.q
                    ? `No entries match “${view.q}”.`
                    : 'No admin changes yet.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {audit.isError && (
          <p className="text-sm text-destructive">{audit.error.message}</p>
        )}
        <TablePager
          data={data}
          noun={['entry', 'entries']}
          onPage={view.setPage}
          pageSize={view.pageSize}
          onPageSize={view.setPageSize}
        />
      </CardContent>
    </Card>
  );
}
