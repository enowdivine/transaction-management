import { Link } from 'react-router-dom';
import type { Transaction } from '../../api/types';
import { formatDateTime } from '../../lib/datetime';
import { formatElapsed } from '../../lib/duration';
import { getErrorMessages } from '../../lib/errors';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { DecisionDialog } from './DecisionDialog';
import { Money } from './Money';
import { StatusBadge } from './StatusBadge';
import { useRowDecision } from './useRowDecision';

/**
 * One transaction below the table's breakpoint.
 *
 * ── WHY A CARD AND NOT A TABLE THAT SCROLLS SIDEWAYS ───────────────────────
 * A horizontally scrolling table is the wrong answer for a review queue. The
 * job is to go down a list deciding things, and a layout where the amount and
 * the decision buttons are never on screen at the same time makes the one
 * action this product exists for into a two-gesture operation per row, with
 * the horizontal position resetting every time. It is also a poor keyboard
 * target and a worse touch one.
 *
 * So the row becomes a card and the columns become a hierarchy. The amount is
 * the largest thing on it, the reference and the status sit above it, the
 * description and the age sit below, and the decision is two full-height
 * buttons at the bottom of the card where a thumb reaches them.
 *
 * ── WHAT THE CARD HAS TO CARRY THAT THE ROW DID NOT ────────────────────────
 * The wide table hides two things behind hover: a copy control and a preview
 * panel with the full description and the wait. There is no hover on touch, so
 * neither exists here and neither is missed: the description is printed in
 * full (clamped at three lines rather than one), the wait is printed as text,
 * and the reference is copied from the detail page, which the whole card is a
 * link to. Nothing is reachable only by hovering.
 *
 * ── ONE LINK, STRETCHED ────────────────────────────────────────────────────
 * The reference anchor is given a pseudo-element covering the card, so the
 * whole card is the tap target while the DOM still holds exactly one link and
 * no nested controls. The decision buttons are raised above it so they stay
 * separately tappable. This is what keeps "tapping the row opens it" true
 * without an onClick on a div, which would have broken middle click, open in
 * new tab, and the keyboard.
 */
export function TransactionCard({ transaction }: { transaction: Transaction }) {
  const {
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
  } = useRowDecision(transaction);

  const waiting = transaction.status === 'PENDING' ? formatElapsed(transaction.createdAt) : null;

  return (
    <li className="border-line relative border-b last:border-b-0">
      <div className="focus-within:bg-surface-hover hover:bg-surface-hover flex flex-col gap-3 p-4 transition-colors">
        <div className="flex items-start justify-between gap-3">
          <Link
            ref={referenceRef}
            to={`/transactions/${transaction.id}`}
            /*
             * after:absolute after:inset-0 is the stretched-link pattern: the
             * anchor's hit area covers the whole card without the card being a
             * control. The <li> is `relative`, which is what the pseudo-element
             * is measured against.
             */
            className="text-ink after:absolute after:inset-0 font-mono text-sm font-medium underline-offset-2 hover:underline"
          >
            {transaction.reference}
          </Link>
          <StatusBadge status={transaction.status} className="shrink-0" />
        </div>

        {/*
         * The amount at display size: on a phone this is the first thing
         * resolved on every card, which is the same priority it has in the
         * table's money column.
         *
         * From sm the date moves up beside it instead of sitting on a line of
         * its own. On a 768px tablet a card is 700px wide and stacking four
         * short left-aligned lines down one edge of it left most of the card
         * empty; pairing the figure with its date puts something at both ends
         * of the line and halves the card's height into the bargain.
         */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
          <p>
            <Money
              amountMinor={transaction.amountMinor}
              currency={transaction.currency}
              variant="summary"
            />
          </p>
          <p className="text-ink-soft text-xs sm:text-right">
            <time dateTime={transaction.createdAt} className="tabular">
              {formatDateTime(transaction.createdAt)}
            </time>
            {waiting === null ? null : (
              <>
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                waiting {waiting}
              </>
            )}
          </p>
        </div>

        <p className="text-ink-muted line-clamp-3 text-sm">
          {transaction.description ?? <span className="text-ink-soft">No description</span>}
        </p>

        {/* Mounted before it has anything to say, so a decision changes the
            text of an existing live region rather than inserting one. */}
        {decidable || decision.decision !== null ? (
          <span role="status" aria-live="polite" className="sr-only">
            {outcome}
          </span>
        ) : null}

        {decidable ? (
          /*
           * relative z-10 lifts the buttons above the stretched link's
           * overlay, so a tap on Approve approves rather than navigating.
           *
           * Full width on a phone, where they are the card's main action and
           * a thumb has to land on one of them without hitting the other.
           * From sm they take their natural width at the right-hand end,
           * because a 340px "Approve" button on a tablet looks like a mistake.
           */
          <div className="relative z-10 flex items-center gap-2 pt-1 sm:justify-end">
            {canApprove ? (
              <Button
                variant="secondary"
                className="flex-1 sm:flex-none"
                onClick={() => setConfirming('approve')}
                loading={decision.isDeciding && decision.decision === 'approve'}
                disabled={decision.isDeciding}
                aria-haspopup="dialog"
                aria-expanded={confirming === 'approve'}
                aria-label={`Approve ${transaction.reference}`}
              >
                Approve
              </Button>
            ) : null}
            {canReject ? (
              <Button
                variant="danger"
                className="flex-1 sm:flex-none"
                onClick={() => setConfirming('reject')}
                loading={decision.isDeciding && decision.decision === 'reject'}
                disabled={decision.isDeciding}
                aria-haspopup="dialog"
                aria-expanded={confirming === 'reject'}
                aria-label={`Reject ${transaction.reference}`}
              >
                Reject
              </Button>
            ) : null}

            {confirming !== null ? (
              <DecisionDialog
                decision={confirming}
                transaction={transaction}
                onConfirm={confirm}
                onDismiss={() => setConfirming(null)}
              />
            ) : null}
          </div>
        ) : null}

        {decision.error !== null ? (
          // Attached to the card, for the same reason the table attaches it to
          // the row: a page banner would say "something failed" and leave the
          // reviewer to work out which of twenty transactions it meant.
          <div className="relative z-10">
            <Alert
              tone={decision.isConflict ? 'warning' : 'error'}
              title={
                decision.isConflict
                  ? `${transaction.reference} was already decided by someone else`
                  : `Could not ${decision.decision === 'reject' ? 'reject' : 'approve'} ${transaction.reference}`
              }
              messages={getErrorMessages(decision.error)}
            >
              <Button variant="secondary" size="sm" onClick={dismiss}>
                Dismiss
              </Button>
            </Alert>
          </div>
        ) : null}
      </div>
    </li>
  );
}
