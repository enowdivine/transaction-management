import type { TransactionListQuery, TransactionStatsQuery } from '../api/types';

/**
 * One key factory per resource. Keys are built here and nowhere else, so an
 * invalidation can never miss a cache entry because of a typo, and the
 * hierarchy (root > list/detail > instance) lets a mutation invalidate every
 * list page with a single prefix.
 */
export const transactionKeys = {
  root: ['transactions'] as const,
  lists: () => [...transactionKeys.root, 'list'] as const,
  /** The query object is part of the key: each filter combination caches apart. */
  list: (query: TransactionListQuery) => [...transactionKeys.lists(), query] as const,
  details: () => [...transactionKeys.root, 'detail'] as const,
  detail: (id: string) => [...transactionKeys.details(), id] as const,
  /**
   * The prefix every stats entry shares. Mutations invalidate it next to
   * lists(), because the strip and the table are two readings of the same rows:
   * refreshing one without the other is how a summary starts lying.
   */
  statsAll: () => [...transactionKeys.root, 'stats'] as const,
  stats: (query: TransactionStatsQuery) => [...transactionKeys.statsAll(), query] as const,
} as const;

export const healthKeys = {
  root: ['health'] as const,
} as const;
