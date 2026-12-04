'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useDebounced } from '@/hooks/use-debounced';

/** How long the search waits after the last keystroke before asking the server. */
export const SEARCH_DEBOUNCE_MS = 300;
/** Rows-per-page choices (the API allows up to 100). */
export const PAGE_SIZES = [10, 20, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 20;

/**
 * State for a server-paged admin table, kept in the URL (`?q=&page=`) so reloads
 * and shared links open the same view. The search box is local state; the URL
 * (and so the server query) only changes once typing has paused.
 * Needs a <Suspense> boundary above it (useSearchParams).
 */
export function useTableUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const sizeParam = Number(params.get('size'));
  const pageSize = (PAGE_SIZES as readonly number[]).includes(sizeParam)
    ? sizeParam
    : DEFAULT_PAGE_SIZE;

  const setView = (next: {
    q?: string;
    page?: number;
    pageSize?: number;
    /** Extra filters kept in the URL (empty string removes one). */
    filters?: Record<string, string>;
  }) => {
    const s = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next.filters ?? {})) {
      if (v) s.set(k, v);
      else s.delete(k);
    }
    const nq = next.q ?? q;
    const np = next.page ?? page;
    const ns = next.pageSize ?? pageSize;
    if (nq) s.set('q', nq);
    else s.delete('q');
    if (np > 1) s.set('page', String(np));
    else s.delete('page');
    if (ns !== DEFAULT_PAGE_SIZE) s.set('size', String(ns));
    else s.delete('size');
    const qs = s.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const [text, setText] = useState(q);
  // The URL can change from outside the box (a link, back/forward): show that search.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    if (q !== text.trim()) setText(q);
  }
  const debounced = useDebounced(text.trim(), SEARCH_DEBOUNCE_MS);
  useEffect(() => {
    // A new search always starts from page 1.
    if (debounced !== q) setView({ q: debounced, page: 1 });
    // setView reads the current URL; only a new debounced term should trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return {
    q,
    page,
    pageSize,
    setPage: (p: number) => setView({ page: p }),
    /** Keeps the first row you were looking at on screen. */
    setPageSize: (size: number) =>
      setView({
        pageSize: size,
        page: Math.floor(((page - 1) * pageSize) / size) + 1,
      }),
    /** An extra filter from the URL (e.g. `type`), '' when unset. */
    filter: (name: string) => params.get(name) ?? '',
    /** Changing a filter starts again from page 1. */
    setFilter: (name: string, value: string) =>
      setView({ filters: { [name]: value }, page: 1 }),
    text,
    setText,
    /** True while typed text hasn't reached the server yet. */
    pending: text.trim() !== q,
  };
}

/** A page past the end (e.g. after the results shrank) moves to the last page the server reports. */
export function useClampPage(
  page: number,
  pageCount: number | undefined,
  setPage: (p: number) => void,
) {
  useEffect(() => {
    if (pageCount !== undefined && page > pageCount) setPage(pageCount);
    // setPage is recreated each render; only the numbers matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageCount]);
}
