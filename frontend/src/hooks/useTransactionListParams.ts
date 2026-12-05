import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  isTransactionSort,
  isTransactionStatus,
  type TransactionListQuery,
  type TransactionSort,
  type TransactionStatus,
} from '../api/types';
import { useDebouncedValue } from './useDebouncedValue';

/**
 * The list view's state lives in the URL, not in component state.
 *
 * Why: a reviewer who filters to PENDING on page 3 and sends that link to a
 * colleague should be sending the view, not the route. It also means a refresh,
 * a back button press and a bookmark all restore the same screen for free, and
 * the query key is derived from parsed URL values rather than a second copy of
 * the same state.
 */

export const DEFAULT_PAGE_SIZE = 20;
/** Mirrors the server-side cap; sending more would just be silently clamped. */
export const MAX_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
const SEARCH_DEBOUNCE_MS = 350;

const PARAM = {
  page: 'page',
  pageSize: 'pageSize',
  search: 'search',
  status: 'status',
  sort: 'sort',
} as const;

function parsePage(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  // A junk or out-of-range page in a hand-edited URL resolves to page 1 rather
  // than being forwarded to the server as a 400.
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parsePageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isInteger(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

/** An unknown status in a hand-edited URL is ignored rather than forwarded. */
function parseStatus(raw: string | null): TransactionStatus | null {
  return raw !== null && isTransactionStatus(raw) ? raw : null;
}

function parseSort(raw: string | null): TransactionSort | null {
  return raw !== null && isTransactionSort(raw) ? raw : null;
}

export interface TransactionListParams {
  /** Exactly what gets sent to the API, and what the query key is built from. */
  query: TransactionListQuery;
  searchInput: string;
  setSearchInput: (value: string) => void;
  /** True between the last keystroke and the debounced term reaching the URL. */
  searchPending: boolean;
  setStatus: (status: TransactionStatus | null) => void;
  setSort: (sort: TransactionSort | null) => void;
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  clearFilters: () => void;
  hasActiveFilters: boolean;
}

export function useTransactionListParams(): TransactionListParams {
  const [searchParams, setSearchParams] = useSearchParams();

  const urlSearch = searchParams.get(PARAM.search) ?? '';
  const [searchInput, setSearchInput] = useState(urlSearch);
  const debouncedSearch = useDebouncedValue(searchInput, SEARCH_DEBOUNCE_MS);

  /**
   * Tracks the last search term that URL and input agreed on. Without it, the
   * two effects below would fight: writing the URL would re-trigger the reader,
   * which would re-set the input, and so on.
   */
  const syncedSearchRef = useRef(urlSearch);

  const updateParams = useCallback(
    (mutate: (next: URLSearchParams) => void, replace: boolean) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          mutate(next);
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  // Debounced input to URL.
  useEffect(() => {
    if (debouncedSearch === syncedSearchRef.current) return;
    syncedSearchRef.current = debouncedSearch;
    updateParams((next) => {
      if (debouncedSearch === '') next.delete(PARAM.search);
      else next.set(PARAM.search, debouncedSearch);
      // A new term invalidates the current page offset: page 3 of the old
      // result set is meaningless for the new one.
      next.delete(PARAM.page);
      // replace, so the back button does not have to walk back through every
      // keystroke the user typed.
    }, true);
  }, [debouncedSearch, updateParams]);

  // URL to input, for back/forward navigation and shared links.
  useEffect(() => {
    if (urlSearch === syncedSearchRef.current) return;
    syncedSearchRef.current = urlSearch;
    setSearchInput(urlSearch);
  }, [urlSearch]);

  const query = useMemo<TransactionListQuery>(
    () => ({
      page: parsePage(searchParams.get(PARAM.page)),
      pageSize: parsePageSize(searchParams.get(PARAM.pageSize)),
      search: urlSearch,
      status: parseStatus(searchParams.get(PARAM.status)),
      sort: parseSort(searchParams.get(PARAM.sort)),
    }),
    [searchParams, urlSearch],
  );

  const setStatus = useCallback(
    (status: TransactionStatus | null) => {
      updateParams((next) => {
        if (status === null) next.delete(PARAM.status);
        else next.set(PARAM.status, status);
        next.delete(PARAM.page);
      }, false);
    },
    [updateParams],
  );

  const setSort = useCallback(
    (sort: TransactionSort | null) => {
      updateParams((next) => {
        if (sort === null) next.delete(PARAM.sort);
        else next.set(PARAM.sort, sort);
        next.delete(PARAM.page);
      }, false);
    },
    [updateParams],
  );

  const setPage = useCallback(
    (page: number) => {
      updateParams((next) => {
        if (page <= 1) next.delete(PARAM.page);
        else next.set(PARAM.page, String(page));
      }, false);
    },
    [updateParams],
  );

  const setPageSize = useCallback(
    (pageSize: number) => {
      updateParams((next) => {
        const clamped = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
        if (clamped === DEFAULT_PAGE_SIZE) next.delete(PARAM.pageSize);
        else next.set(PARAM.pageSize, String(clamped));
        // Row 41 of the old page size is not row 41 of the new one.
        next.delete(PARAM.page);
      }, false);
    },
    [updateParams],
  );

  const clearFilters = useCallback(() => {
    syncedSearchRef.current = '';
    setSearchInput('');
    updateParams((next) => {
      next.delete(PARAM.search);
      next.delete(PARAM.status);
      next.delete(PARAM.sort);
      next.delete(PARAM.page);
    }, false);
  }, [updateParams]);

  const hasActiveFilters =
    query.search !== '' || query.status !== null || query.sort !== null || searchInput !== '';

  return {
    query,
    searchInput,
    setSearchInput,
    searchPending: searchInput !== debouncedSearch,
    setStatus,
    setSort,
    setPage,
    setPageSize,
    clearFilters,
    hasActiveFilters,
  };
}
