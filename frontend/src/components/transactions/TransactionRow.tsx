import { Link } from 'react-router-dom';
import type { Transaction } from '../../api/types';
import { useRowReveal } from '../../hooks/useRowReveal';
import { cx } from '../../lib/cx';
import { formatDate, formatTime } from '../../lib/datetime';
import { formatElapsed } from '../../lib/duration';
import { getErrorMessages } from '../../lib/errors';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { ChevronRightIcon } from '../ui/icons';
import { DecisionDialog } from './DecisionDialog';
import { RowPreview } from './RowPreview';
import { Money } from './Money';
import { StatusBadge } from './StatusBadge';
import { BODY_CELL_CLASS, PENDING_MARKER_CLASS, TRANSACTION_COLUMNS } from './tableLayout';
import { TransactionReference } from './TransactionReference';
import { useRowDecision } from './useRowDecision';

/**
 * One transaction, and the decision on it. The wide-screen form; see
 * TransactionCard for the same item below the table's breakpoint.
 *
 * A reviewer works a queue of a hundred and twenty six pending items. Opening
 * each one to answer a yes or no question, then navigating back, is the wrong
 * shape for that job, so the decision lives on the row. The row owns the
 * mutation rather than the table, which is what makes "this row is working" and
 * "this row has a message" mean one row and not all of them.
 *
 * It renders a fragment of up to two <tr>s: the transaction, and, only when a
 * decision from this row failed, the message about it directly underneath.
 *
 * ── WHAT THE ROW REVEALS ───────────────────────────────────────────────────
 * On hover and on focus-within, two extras appear: a copy control beside the
 * reference, and a preview panel under the description. Both are off on touch,
 * and both live in space the row has already paid for, so nothing in the table
 * moves when they appear. See useRowReveal for the trigger and RowPreview for
 * the panel.
 *
 * Nothing is reachable ONLY through that reveal. The preview shows the full
 * description, which is in the DOM behind it and read in full by a screen
 * reader, and the wait, which the created cell also speaks. This matters most
 * on touch, where there is no hover at all: that is why the narrow layout is
 * cards rather than this table with a reveal nobody can trigger.
 *
 * Neither extra is nested inside the reference link. A copy control inside an
 * anchor is a control inside a control: activating it navigates, and the usual
 * patch of stopping propagation fixes the mouse while leaving the keyboard and
 * the screen reader broken. They are siblings in the same cell instead.
 */

/**
 * The reveal transition, shared by both extras so they fade in together.
 *
 * `opacity-0` rather than `hidden` or a conditional render: the element stays
 * in the layout at rest, so the slot it occupies is reserved on every row and
 * the reference beside it cannot reflow when the control appears.
 *
 * `pointer-events-none` while invisible is the pair to that. An element that is
 * transparent but clickable is a trap for the mouse. The keyboard is unaffected
 * by pointer-events, so Tab still reaches the control, and the focus it lands
 * with is itself what reveals it.
 */
const REVEAL_CLASS = 'transition-opacity duration-100';
const REVEALED = 'opacity-100';
const AT_REST = 'pointer-events-none opacity-0';

export function TransactionRow({ transaction }: { transaction: Transaction }) {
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
  const reveal = useRowReveal<HTMLTableRowElement>();

  /**
   * How long a pending transaction has been waiting, phrased at render time
   * from the timestamp so it cannot go stale in an open tab. null on a decided
   * row, where the wait is over and the figure would mean nothing.
   */
  const waiting = transaction.status === 'PENDING' ? formatElapsed(transaction.createdAt) : null;

  /*
   * The marker is driven by the status rather than by `decidable`. They
   * agree today, but they are answers to different questions: `decidable`
   * asks what the server will still accept, and the marker says what the
   * reviewer is looking at. A transaction frozen by an upstream rule is
   * still a pending one, and the queue should not quietly lose it.
   */
  const isPending = transaction.status === 'PENDING';

  return (
    <>
      <tr className="group hover:bg-surface-hover transition-colors" {...reveal.handlers}>
        <th
          scope="row"
          className={cx(
            BODY_CELL_CLASS,
            'text-left font-normal whitespace-nowrap',
            isPending && PENDING_MARKER_CLASS,
          )}
        >
          {/* gap-1.5, not gap-1: the copy control's focus ring is drawn at a
              2px offset and would otherwise sit on the last character of the
              reference. */}
          <div className="flex items-center gap-1.5">
            {/*
             * A link, not a row click handler: middle click, copy link address,
             * open in a new tab and keyboard navigation all keep working, and the
             * row still reacts on hover.
             *
             * It also keeps the row free of the usual accessibility trap here. A
             * row that is itself a link or carries an onClick cannot hold buttons
             * without nesting one control inside another, and the usual patch for
             * that, stopPropagation on the button, fixes the mouse and leaves the
             * keyboard and the screen reader broken. Navigation and decision are
             * instead two sibling controls in two different cells: one anchor,
             * two buttons, no ancestor relationship and nothing to swallow.
             */}
            <Link
              ref={referenceRef}
              to={`/transactions/${transaction.id}`}
              // min-w-0 so the anchor is allowed to shrink inside the flex row
              // and truncate, instead of pushing the copy control out of the
              // fixed-width column.
              className="text-ink group-hover:text-accent min-w-0 truncate font-mono text-xs font-medium tracking-tight underline-offset-2 group-hover:underline"
            >
              <TransactionReference reference={transaction.reference} />
            </Link>

            {/*
             * The reference is the value a reviewer pastes into a ticket or a
             * log search, and the table is where they are when they want it,
             * so the control is here rather than only on the detail page.
             *
             * Revealed, not permanent: a copy icon on twenty rows is twenty
             * pieces of furniture competing with the data. The column is a
             * declared width under table-fixed, so the slot exists whether the
             * control is visible or not.
             */}
            <CopyButton
              value={transaction.reference}
              // Names the value, not the action: a page of these would
              // otherwise give a screen reader twenty controls called "Copy".
              label={`reference ${transaction.reference}`}
              className={cx(
                'shrink-0',
                REVEAL_CLASS,
                reveal.revealed ? REVEALED : AT_REST,
                /*
                 * The control's own visible "Copied" word is taken down to
                 * screen-reader-only in this one place. On the detail page it
                 * has room; here it would widen the cell mid-interaction and
                 * truncate the reference the user just copied, which is the
                 * one thing this must not do. The announcement is unaffected,
                 * because sr-only keeps the live region in the accessibility
                 * tree, and the visible confirmation is still there: the
                 * control's mark swaps to a tick.
                 */
                '[&_[role=status]]:sr-only',
              )}
            />
          </div>
        </th>
        <td className={cx(BODY_CELL_CLASS, 'text-right whitespace-nowrap')}>
          <Money amountMinor={transaction.amountMinor} currency={transaction.currency} />
        </td>
        <td className={BODY_CELL_CLASS}>
          <StatusBadge status={transaction.status} />
        </td>
        {/*
         * The anchor for the preview panel, and therefore `relative`. The
         * truncation moved off this cell and onto the span inside it: `truncate`
         * carries `overflow: hidden`, which would have clipped an absolutely
         * positioned child to the width of the column.
         */}
        <td className={cx(BODY_CELL_CLASS, 'text-ink-muted relative')}>
          <span className="block truncate">
            {transaction.description ?? <span className="text-ink-soft">No description</span>}
          </span>
          {reveal.revealed ? <RowPreview transaction={transaction} /> : null}
        </td>
        <td className={cx(BODY_CELL_CLASS, 'whitespace-nowrap')}>
          <time dateTime={transaction.createdAt} className="tabular text-ink-muted">
            {formatDate(transaction.createdAt)}
            <span className="text-ink-soft ml-1.5">{formatTime(transaction.createdAt)}</span>
            {/*
             * The preview panel is hidden from assistive tech, because
             * everything in it is already in this row except the phrasing of
             * the wait. This is that phrasing, spoken with the date it is
             * derived from, so the reveal is not the only way to hear it.
             */}
            {waiting === null ? null : <span className="sr-only">, waiting {waiting}</span>}
          </time>
        </td>

        <td className={cx(BODY_CELL_CLASS, 'text-right')}>
          {/* Mounted before it has anything to say, and only on a row that can
              still be decided, so the announcement is a change to an existing
              live region rather than a region appearing with text in it. */}
          {decidable || decision.decision !== null ? (
            <span role="status" aria-live="polite" className="sr-only">
              {outcome}
            </span>
          ) : null}

          {decidable ? (
            <div className="flex items-center justify-end gap-1">
              {canApprove ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirming('approve')}
                  loading={decision.isDeciding && decision.decision === 'approve'}
                  disabled={decision.isDeciding}
                  // Both controls open a dialog rather than acting, and say so.
                  aria-haspopup="dialog"
                  aria-expanded={confirming === 'approve'}
                  // Every pending row has an Approve button, so the reference is
                  // part of the name: "Approve" alone names a hundred controls.
                  aria-label={`Approve ${transaction.reference}`}
                >
                  Approve
                </Button>
              ) : null}
              {canReject ? (
                <Button
                  variant="danger"
                  size="sm"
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

              {/* Neither button is disabled while its dialog is open: the
                  backdrop already blocks the row, and the dialog has to be able
                  to hand focus back to a control that can still take it. */}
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
        </td>

        <td className={cx(BODY_CELL_CLASS, 'text-right')}>
          {/* Driven by the same reveal as the rest, so a keyboard user sees the
              affordance too rather than only a mouse user. */}
          <ChevronRightIcon
            className={cx(
              'text-ink-soft ml-auto size-3.5',
              REVEAL_CLASS,
              reveal.revealed ? REVEALED : 'opacity-0',
            )}
          />
        </td>
      </tr>

      {decision.error !== null ? (
        /*
         * Attached to the row, not raised as a page banner. In a queue of a
         * hundred rows a banner says "something failed" and leaves the reviewer
         * to work out which decision it was about; here the message is already
         * next to the transaction it belongs to, under the badge that the
         * refetch has by now corrected.
         *
         * It lives in the mutation's state, so it survives that refetch. It does
         * not survive the row leaving the page, which is what happens when the
         * status filter is set to pending: there the row's departure is itself
         * the answer.
         */
        <tr>
          <td colSpan={TRANSACTION_COLUMNS.length} className="border-line border-b px-4 py-2">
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
          </td>
        </tr>
      ) : null}
    </>
  );
}
