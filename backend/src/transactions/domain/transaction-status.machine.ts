import { TransactionStatus } from '@prisma/client';

/**
 * The transaction lifecycle, as data.
 *
 * ── WHY A TABLE AND NOT `if` STATEMENTS ───────────────────────────────────
 * Scattered conditionals answer "may I approve this" in the approve handler
 * and "may I reject this" in the reject handler, and the two drift. The rule
 * that actually matters is a property of the lifecycle, not of either
 * endpoint, so it lives in one place that both read and that a test can
 * enumerate exhaustively.
 *
 * It is also the artefact to change when the lifecycle grows. Adding a
 * REVERSED state, or a settlement step between approval and completion, is an
 * edit to this map and its tests. Nothing else in the codebase decides what
 * may follow what.
 */
const ALLOWED_TRANSITIONS: Readonly<Record<TransactionStatus, readonly TransactionStatus[]>> = {
  /* A pending transaction is the only one awaiting a decision. */
  [TransactionStatus.PENDING]: [TransactionStatus.APPROVED, TransactionStatus.REJECTED],

  /* ── BOTH DECIDED STATES ARE TERMINAL, AND THAT IS A DELIBERATE CHOICE ───
     Reversing an approval is a real business need, but it is not an edit to
     this row. Money has usually moved by then, so the correct shape is a
     compensating entry that is itself auditable, not a status flipped back
     to hide that the approval happened. Allowing APPROVED -> REJECTED here
     would quietly destroy that record, which is the thing the history table
     exists to preserve. */
  [TransactionStatus.APPROVED]: [],
  [TransactionStatus.REJECTED]: [],
};

/** Every state a transaction can be moved INTO by a decision. */
export const DECISION_STATUSES = [
  TransactionStatus.APPROVED,
  TransactionStatus.REJECTED,
] as const;

export type DecisionStatus = (typeof DECISION_STATUSES)[number];

/** Is this move permitted by the lifecycle? */
export function canTransition(from: TransactionStatus, to: TransactionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Which statuses a transaction in this state may still move to.
 *
 * Exposed so the API can tell a client what is possible rather than making it
 * guess and handle a 409. The frontend uses it to decide whether to render
 * the Approve and Reject buttons at all.
 */
export function allowedTransitionsFrom(from: TransactionStatus): readonly TransactionStatus[] {
  return ALLOWED_TRANSITIONS[from];
}

/**
 * Why a move was refused, in words aimed at the person reading the API
 * response rather than at the developer who wrote the rule.
 *
 * Separate from `canTransition` on purpose: the predicate is used in hot
 * paths and in tests where only the boolean matters, and building a sentence
 * there would be waste. This is called once, on the failure path.
 */
export function explainRefusal(from: TransactionStatus, to: TransactionStatus): string {
  if (from === to) {
    return `Transaction is already ${from.toLowerCase()}.`;
  }

  if (ALLOWED_TRANSITIONS[from].length === 0) {
    return (
      `Transaction is ${from.toLowerCase()} and can no longer be changed. ` +
      `Only pending transactions can be approved or rejected.`
    );
  }

  return `A ${from.toLowerCase()} transaction cannot move to ${to.toLowerCase()}.`;
}
