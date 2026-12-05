import { useState } from 'react';
import type { Transaction } from '../api/types';
import { isConflictError } from '../lib/errors';
import { useApproveTransaction } from './useApproveTransaction';
import { useRejectTransaction } from './useRejectTransaction';

export type Decision = 'approve' | 'reject';

export interface DecisionController {
  /** The reason is optional for both outcomes; the server records it either way. */
  decide: (decision: Decision, reason?: string) => void;
  /** Clears the last outcome, so a surfaced error can be dismissed. */
  reset: () => void;
  /** Which decision was triggered last, which is what any message is about. */
  decision: Decision | null;
  isDeciding: boolean;
  isSuccess: boolean;
  /** The transaction as the server returned it, for announcing the outcome. */
  result: Transaction | undefined;
  error: Error | null;
  /** Someone else decided this transaction first. */
  isConflict: boolean;
}

/**
 * One decision, for one transaction, wherever the decision is taken.
 *
 * The detail page's panel and every pending table row go through this, so there
 * is a single path from a click to the API: the cache invalidation, the 409
 * handling and the "optional means omitted" rule are written once. Each caller
 * gets its own instance, which is what keeps one row's in-flight state and one
 * row's error from leaking into the row beside it.
 */
export function useDecision(id: string): DecisionController {
  const [decision, setDecision] = useState<Decision | null>(null);

  const approve = useApproveTransaction();
  const reject = useRejectTransaction();

  // Only the mutation the user actually triggered last should be reporting.
  const active = decision === 'approve' ? approve : decision === 'reject' ? reject : null;

  return {
    decide: (next, reason) => {
      setDecision(next);
      const trimmed = reason?.trim() ?? '';
      // The contract's `reason` is optional, and optional means absent from the
      // body rather than present and empty.
      const input = { id, ...(trimmed === '' ? {} : { reason: trimmed }) };
      if (next === 'approve') approve.mutate(input);
      else reject.mutate(input);
    },
    reset: () => {
      setDecision(null);
      approve.reset();
      reject.reset();
    },
    decision,
    // Either request in flight locks both controls: two decisions on one
    // transaction is exactly the race the server answers with a 409.
    isDeciding: approve.isPending || reject.isPending,
    isSuccess: active?.isSuccess ?? false,
    result: active?.data,
    error: active?.error ?? null,
    isConflict: isConflictError(active?.error),
  };
}
