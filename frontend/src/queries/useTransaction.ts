import { useQuery } from '@tanstack/react-query';
import { getTransaction } from '../api/transactions';
import type { TransactionDetail } from '../api/types';
import { transactionKeys } from './keys';

export function useTransaction(id: string) {
  return useQuery<TransactionDetail>({
    queryKey: transactionKeys.detail(id),
    queryFn: ({ signal }) => getTransaction(id, signal),
    // Guards against a route rendering with an empty param; a 404 is handled by
    // the page, but there is no point asking the server about "".
    enabled: id !== '',
  });
}
