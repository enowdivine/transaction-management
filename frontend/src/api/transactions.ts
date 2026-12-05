import { API_BASE_PATH, request, requestFile, type FileResponse } from '../lib/http';
import type {
  CreateTransactionInput,
  DecisionInput,
  Paginated,
  Transaction,
  TransactionDetail,
  TransactionExportQuery,
  TransactionListQuery,
  TransactionStats,
  TransactionStatsQuery,
} from './types';

/**
 * Endpoint functions: one per route, no caching concerns, no React. The query
 * hooks in src/queries compose these, which keeps the HTTP surface readable in
 * one file and testable without a QueryClient.
 */

const TRANSACTIONS_PATH = `${API_BASE_PATH}/transactions`;

export function listTransactions(
  query: TransactionListQuery,
  signal: AbortSignal,
): Promise<Paginated<Transaction>> {
  return request<Paginated<Transaction>>(TRANSACTIONS_PATH, {
    // null/empty params are stripped by the client, so an unset filter is
    // absent from the URL and the server applies its own default.
    query: {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      sort: query.sort,
    },
    signal,
  });
}

/**
 * The aggregate behind the summary strip. It takes the same two filters as the
 * list so the strip describes the set the reviewer is actually looking at, and
 * the query object is built by toStatsQuery rather than assembled here, so the
 * two requests cannot be given different filters.
 */
export function getTransactionStats(
  query: TransactionStatsQuery,
  signal: AbortSignal,
): Promise<TransactionStats> {
  return request<TransactionStats>(`${TRANSACTIONS_PATH}/stats`, {
    query: { search: query.search, status: query.status },
    signal,
  });
}

/**
 * The whole filtered set as a CSV file, streamed by the server.
 *
 * It is given the same query object the summary band is given, derived once by
 * toStatsQuery, so what downloads is the set the reviewer is looking at rather
 * than a second interpretation of the same filters. Paging is deliberately not
 * forwarded: the export is of the filtered set, not of the page.
 */
export function exportTransactionsCsv(query: TransactionExportQuery): Promise<FileResponse> {
  return requestFile(`${TRANSACTIONS_PATH}/export`, {
    query: { search: query.search, status: query.status },
  });
}

export function getTransaction(id: string, signal: AbortSignal): Promise<TransactionDetail> {
  return request<TransactionDetail>(`${TRANSACTIONS_PATH}/${encodeURIComponent(id)}`, { signal });
}

export function createTransaction(input: CreateTransactionInput): Promise<Transaction> {
  return request<Transaction>(TRANSACTIONS_PATH, {
    method: 'POST',
    // amountMinor is sent as the string the user's input produced. The contract
    // accepts a string, and sending a number here would reintroduce the exact
    // precision loss the string representation exists to prevent.
    body: input,
  });
}

export function approveTransaction({ id, reason }: DecisionInput): Promise<Transaction> {
  return request<Transaction>(`${TRANSACTIONS_PATH}/${encodeURIComponent(id)}/approve`, {
    method: 'PATCH',
    body: reason === undefined ? {} : { reason },
  });
}

export function rejectTransaction({ id, reason }: DecisionInput): Promise<Transaction> {
  return request<Transaction>(`${TRANSACTIONS_PATH}/${encodeURIComponent(id)}/reject`, {
    method: 'PATCH',
    body: reason === undefined ? {} : { reason },
  });
}
