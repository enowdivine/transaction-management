import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getTransactionStats } from '../api/transactions';
import type { TransactionStats, TransactionStatsQuery } from '../api/types';
import { transactionKeys } from './keys';

/**
 * The aggregate behind the dashboard's summary strip and the header's pending
 * count.
 *
 * placeholderData mirrors useTransactions deliberately. Both queries keep their
 * previous answer while the next filter is in flight, so while the user types
 * the strip and the table are stale *together* rather than one of them blanking
 * and the other not. The dashboard dims both from the same flag, so a figure on
 * screen is never presented as current when it is one request behind.
 */
export function useTransactionStats(query: TransactionStatsQuery) {
  return useQuery<TransactionStats>({
    queryKey: transactionKeys.stats(query),
    queryFn: ({ signal }) => getTransactionStats(query, signal),
    placeholderData: keepPreviousData,
  });
}
