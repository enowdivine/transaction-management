import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DecisionInput, Transaction, TransactionDetail } from '../api/types';
import { isConflictError } from '../lib/errors';
import { transactionKeys } from './keys';

/**
 * Approve and reject differ only in the endpoint they call, so the cache
 * behaviour lives here once and the two named hooks stay thin.
 *
 * The 409 path is the interesting one: it means someone else decided this
 * transaction first. That is a legitimate outcome of concurrent review, not a
 * client bug, so the error is handed to the caller to render inline **and** the
 * caches are invalidated here, which means the screen behind the message
 * repaints with the decision that actually won.
 */
export function useDecisionMutation(
  mutationFn: (input: DecisionInput) => Promise<Transaction>,
): ReturnType<typeof useMutation<Transaction, Error, DecisionInput>> {
  const queryClient = useQueryClient();

  return useMutation<Transaction, Error, DecisionInput>({
    mutationFn,
    // Deciding the same transaction twice is never useful, and a retried PATCH
    // after a 409 would just produce a second 409.
    retry: false,
    onSuccess: (updated) => {
      // Merge rather than replace: the PATCH response is a Transaction and
      // carries no statusHistory, so overwriting the detail entry would drop
      // the timeline until the refetch lands.
      queryClient.setQueryData<TransactionDetail>(transactionKeys.detail(updated.id), (current) =>
        current ? { ...current, ...updated } : undefined,
      );
      void queryClient.invalidateQueries({ queryKey: transactionKeys.detail(updated.id) });
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists() });
      // Always with the lists, never instead of them: a decision changes the
      // row AND the counts, and a dashboard whose table has dropped a pending
      // row while the strip still counts it is worse than no strip at all.
      void queryClient.invalidateQueries({ queryKey: transactionKeys.statsAll() });
    },
    onError: (error, variables) => {
      if (!isConflictError(error)) return;
      // Our view of this transaction is provably out of date. Refetch it and
      // the lists so the UI stops claiming it is still pending.
      void queryClient.invalidateQueries({ queryKey: transactionKeys.detail(variables.id) });
      void queryClient.invalidateQueries({ queryKey: transactionKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: transactionKeys.statsAll() });
    },
  });
}
