import { useRef, useState } from 'react';
import type { Transaction } from '../../api/types';
import { useDecision, type Decision } from '../../queries/useDecision';
import { statusLabel } from './statusLabels';

/**
 * Everything a list item needs to decide a transaction, shared by the table
 * row and the card that replaces it on a narrow screen.
 *
 * The two render completely differently and must behave identically: the same
 * mutation, the same confirmation dialog, the same 409 handling, the same
 * announcement, and the same rule about where focus goes when the dialog
 * closes. Keeping that in a hook is what stops the phone version quietly
 * becoming a second, worse implementation of approving a payment.
 */
export function useRowDecision(transaction: Transaction) {
  const decision = useDecision(transaction.id);
  /** Which decision is being confirmed, and therefore which dialog is open. */
  const [confirming, setConfirming] = useState<Decision | null>(null);

  /**
   * Where focus goes when a dialog closes. Both layouts point this at their
   * own reference link, which is the one control in the item that is never
   * disabled and never unmounted by the decision landing.
   */
  const referenceRef = useRef<HTMLAnchorElement>(null);

  /*
   * The server publishes the state machine on every transaction, so the item
   * asks what is allowed instead of deciding for itself what PENDING implies.
   * The two are the same answer today, and the server stays right if a
   * reversal or a fourth status is ever added behind it.
   */
  const canApprove = transaction.allowedTransitions.includes('APPROVED');
  const canReject = transaction.allowedTransitions.includes('REJECTED');
  const decidable = canApprove || canReject;

  // Spoken once, when the decision lands. The badge is the visual answer; this
  // is the same answer for a reviewer who is not looking at the item.
  const outcome =
    decision.isSuccess && decision.result !== undefined
      ? `${transaction.reference} ${statusLabel(decision.result.status).toLowerCase()}`
      : '';

  function confirm(reason: string) {
    if (confirming === null) return;
    /*
     * Focus is moved before the dialog unmounts, and the dialog honours a
     * caller that has already placed it. It goes to the item's reference link
     * rather than back to the button that opened the dialog, because that
     * button is disabled for as long as the request is in flight, and focus
     * left on an element about to be disabled ends up on <body>. The link is
     * in the same item, so the reviewer keeps their place either way.
     */
    referenceRef.current?.focus();
    decision.decide(confirming, reason);
    setConfirming(null);
  }

  /** Clears a failed decision's message, after parking focus somewhere safe. */
  function dismiss() {
    // Focus first: the dismiss control is about to unmount with the alert.
    referenceRef.current?.focus();
    decision.reset();
  }

  return {
    decision,
    confirming,
    setConfirming,
    confirm,
    dismiss,
    referenceRef,
    canApprove,
    canReject,
    decidable,
    outcome,
  };
}
