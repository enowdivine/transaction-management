import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createTransaction } from '../api/transactions';
import type { CreateTransactionInput, Transaction } from '../api/types';
import { transactionKeys } from './keys';

export function useCreateTransaction() {
  const queryClient = useQueryClient();

  return useMutation<Transaction, Error, CreateTransactionInput>({
    mutationFn: createTransaction,
    onSuccess: (created) => {
      // Seed the detail cache so navigating straight to the new transaction
      // renders immediately; statusHistory is absent from a create response, so
      // the detail query still fetches to fill it in.
      void queryClient.invalidateQueries({ queryKey: transactionKeys.detail(created.id) });
      // Every list page and filter combination is now potentially stale, and so
      // is every summary derived from them: a new transaction is pending, which
      // moves both the counts and the pending value.
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: transactionKeys.statsAll() });
    },
  });
}
