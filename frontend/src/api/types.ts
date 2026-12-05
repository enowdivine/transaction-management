/**
 * Wire types. These mirror the backend contract exactly, including the fact
 * that `amountMinor` arrives as a **string**.
 *
 * Why a string: an amount in minor units can exceed Number.MAX_SAFE_INTEGER
 * (2^53 - 1). JSON.parse would silently round it, and the corruption would only
 * surface during reconciliation, long after the request. So the value stays a
 * string from the socket to the pixel, and nothing in this data layer calls
 * Number() on it. See src/lib/money.ts for the formatting path.
 */

export const TRANSACTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

/**
 * Currencies and their minor-unit exponent. XAF and XOF are zero-decimal
 * currencies: 1000 XAF is literally 1000, not 10.00. Assuming two decimals
 * everywhere would show every CFA amount 100x too small.
 */
export const CURRENCY_DECIMALS = {
  XAF: 0,
  XOF: 0,
  USD: 2,
  EUR: 2,
  NGN: 2,
} as const satisfies Record<string, number>;

export type Currency = keyof typeof CURRENCY_DECIMALS;
export const CURRENCIES = Object.keys(CURRENCY_DECIMALS) as Currency[];

export interface Transaction {
  id: string;
  reference: string;
  /** Integer in minor units, as a string. Never parse into a number. */
  amountMinor: string;
  currency: Currency;
  description: string | null;
  status: TransactionStatus;
  /**
   * The statuses this transaction may still move to, decided by the server.
   *
   * The UI reads this instead of inferring the answer from `status`, because
   * the state machine belongs to the backend: if a fourth status or a reversal
   * rule appears there, a client that asks "is it pending?" starts lying, while
   * one that asks "what is allowed?" keeps telling the truth. It is empty on a
   * transaction that has already been decided.
   */
  allowedTransitions: TransactionStatus[];
  createdAt: string;
  updatedAt: string;
}

export interface StatusHistoryEntry {
  id: string;
  /** null on the entry that records creation. */
  fromStatus: TransactionStatus | null;
  toStatus: TransactionStatus;
  reason: string | null;
  createdAt: string;
}

/** GET /api/transactions/:id adds the history, oldest first. */
export interface TransactionDetail extends Transaction {
  statusHistory: StatusHistoryEntry[];
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface TransactionListQuery {
  page: number;
  pageSize: number;
  search: string;
  status: TransactionStatus | null;
  sort: TransactionSort | null;
}

/**
 * One currency's pending total. An array of these, never a single figure,
 * because minor units mean different things per currency and the exponents
 * differ: 100 XAF is 100 francs and 100 USD is one dollar. There is no exchange
 * rate in this contract, so there is no arithmetic that can combine them.
 */
export interface PendingCurrencyTotal {
  currency: Currency;
  /** Minor units as a string, for the same reason every other amount is. */
  amountMinor: string;
  count: number;
}

/** GET /api/transactions/stats, verified against the running server. */
export interface TransactionStats {
  countsByStatus: Record<TransactionStatus, number>;
  pendingByCurrency: PendingCurrencyTotal[];
  /** null when the filtered set contains nothing pending. */
  oldestPendingCreatedAt: string | null;
}

/**
 * The stats endpoint accepts the list's `search` and `status` and nothing else:
 * it describes a whole filtered set, so page, pageSize and sort are meaningless
 * to it.
 */
export interface TransactionStatsQuery {
  search: string;
  status: TransactionStatus | null;
}

/**
 * Derives the stats query from the list query, in one place.
 *
 * This is what stops the summary strip and the table from describing different
 * sets of rows. Both come from the single parsed list query, so there is no
 * second copy of "the current filters" to fall out of step, and a filter added
 * to the list later has exactly one place to be forwarded from.
 */
export function toStatsQuery(query: TransactionListQuery): TransactionStatsQuery {
  return { search: query.search, status: query.status };
}

/**
 * The CSV export takes the same two filters, and for the same reason: it
 * exports a whole filtered set, so paging it would be meaningless. The server
 * rejects `page`, `pageSize` and `sort` rather than ignoring them.
 *
 * An alias rather than a second interface, because the day the two endpoints
 * stop agreeing is the day a reviewer exports a different set of rows from the
 * one the summary above the button just described. Keeping them the same type
 * makes that disagreement a compile error. `toStatsQuery` is therefore also
 * the only place the export's filters are derived.
 */
export type TransactionExportQuery = TransactionStatsQuery;

/**
 * The one place the contract is underspecified: it names a `sort` parameter but
 * not its vocabulary. `field:direction` is the convention this UI assumes, and
 * it is only ever sent when the user picks a non-default order, so the first
 * paint always uses the server's own default ordering. If the vocabulary turns
 * out to differ, the server's 400 is rendered in the list error state rather
 * than swallowed.
 */
export const TRANSACTION_SORTS = ['createdAt:desc', 'createdAt:asc'] as const;
export type TransactionSort = (typeof TRANSACTION_SORTS)[number];

export interface CreateTransactionInput {
  /** Minor units as a string, for the same reason it is read as a string. */
  amountMinor: string;
  currency: Currency;
  description?: string;
}

export interface DecisionInput {
  id: string;
  reason?: string;
}

/** Nest's exception filter shape. `message` is a string or an array of them. */
export interface ApiErrorPayload {
  statusCode: number;
  message: string | string[];
  error: string;
  timestamp: string;
  path: string;
}

/**
 * Runtime guards for the three closed vocabularies. Used so that a value
 * arriving from a <select> or a URL becomes a typed union by being checked,
 * never by being cast.
 */
export function isCurrency(value: string): value is Currency {
  return Object.hasOwn(CURRENCY_DECIMALS, value);
}

export function isTransactionStatus(value: string): value is TransactionStatus {
  return TRANSACTION_STATUSES.some((status) => status === value);
}

export function isTransactionSort(value: string): value is TransactionSort {
  return TRANSACTION_SORTS.some((sort) => sort === value);
}
