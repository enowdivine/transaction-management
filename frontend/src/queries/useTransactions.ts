import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { listTransactions } from '../api/transactions';
import type { Paginated, Transaction, TransactionListQuery } from '../api/types';
import { transactionKeys } from './keys';

export function useTransactions(query: TransactionListQuery) {
  return useQuery<Paginated<Transaction>>({
    queryKey: transactionKeys.list(query),
    queryFn: ({ signal }) => listTransactions(query, signal),
    // Keep the previous page on screen while the next one loads, so paging and
    // typing do not blank the table out on every keystroke.
    placeholderData: keepPreviousData,
  });
}
