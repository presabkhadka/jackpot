'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Page } from '@jackpot/shared';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PAGE_SIZES } from '@/hooks/use-table-url-state';
import { num } from '@/lib/api';

/** "Showing A–B of N" with Previous / Page X of Y / Next, for a server-paged table. */
export function TablePager({
  data,
  noun,
  onPage,
  pageSize,
  onPageSize,
}: {
  data: Page<unknown> | undefined;
  /** Singular and plural, e.g. ['player', 'players']. */
  noun: [string, string];
  onPage: (page: number) => void;
  pageSize: number;
  onPageSize: (size: number) => void;
}) {
  if (!data || data.total === 0) return null;
  const from = (data.page - 1) * data.pageSize + 1;
  const to = Math.min(data.page * data.pageSize, data.total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <p className="tabular-nums">
        Showing {num(from)}–{num(to)} of {num(data.total)}{' '}
        {data.total === 1 ? noun[0] : noun[1]}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          <span className="whitespace-nowrap">Rows per page</span>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => onPageSize(Number(v))}
          >
            <SelectTrigger
              size="sm"
              className="w-[4.5rem]"
              aria-label="Rows per page"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {PAGE_SIZES.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <Button
          variant="outline"
          size="sm"
          disabled={data.page <= 1}
          onClick={() => onPage(data.page - 1)}
        >
          <ChevronLeft /> Previous
        </Button>
        <span className="tabular-nums">
          Page {num(data.page)} of {num(data.pageCount)}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={data.page >= data.pageCount}
          onClick={() => onPage(data.page + 1)}
        >
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
