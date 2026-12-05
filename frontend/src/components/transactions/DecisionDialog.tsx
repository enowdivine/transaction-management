import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Transaction } from '../../api/types';
import type { Decision } from '../../queries/useDecision';
import { Button } from '../ui/Button';
import { TEXTAREA_CLASS } from '../ui/controls';
import { Field } from '../ui/Field';
import { fieldDescriptionIds } from '../ui/fieldIds';
import { Modal } from '../ui/Modal';
import { SUBPANEL_CLASS } from '../ui/surfaces';
import { Money } from './Money';

/**
 * One dialog, parameterised by the decision, rather than an approve modal and
 * a reject modal that start identical and drift.
 *
 * The differences between the two outcomes are data, not structure: a verb, a
 * button tone, and whether the reason is required. Everything a reviewer needs
 * in order to confirm is the same either way.
 */
const COPY: Record<
  Decision,
  { title: string; lead: string; confirm: string; hint: string; asksForReason: boolean }
> = {
  approve: {
    title: 'Approve this transaction?',
    lead: 'Approving releases this payment. It cannot be undone from here.',
    confirm: 'Approve transaction',
    hint: '',
    /* ── WHY APPROVE DOES NOT ASK FOR A REASON ───────────────────────────
       An approval's reason is almost always "it was correct", which is what
       approving already says. Asking anyway trains the reviewer to type a
       character to dismiss the field, and a history full of "ok" is worse
       than a history that records the decision and its time. A rejection is
       the opposite: it is the one a customer queries, and the one nobody can
       reconstruct a week later from a timestamp. */
    asksForReason: false,
  },
  reject: {
    title: 'Reject this transaction?',
    lead: 'Rejecting stops this payment. It cannot be undone from here.',
    confirm: 'Reject transaction',
    hint: 'Recorded on the status history.',
    asksForReason: true,
  },
};

interface DecisionDialogProps {
  decision: Decision;
  transaction: Transaction;
  onConfirm: (reason: string) => void;
  onDismiss: () => void;
}

export function DecisionDialog({
  decision,
  transaction,
  onConfirm,
  onDismiss,
}: DecisionDialogProps) {
  const [reason, setReason] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const reasonId = `decision-reason-${transaction.id}`;
  const copy = COPY[decision];

  const incomplete = copy.asksForReason && reason.trim() === '';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (incomplete) return;
    onConfirm(reason.trim());
  }

  return (
    <Modal
      title={copy.title}
      onDismiss={onDismiss}
      /* Approve has no field to fill in, so focus goes to Cancel: the
         reversible action, never the one that releases a payment, so a
         stray Enter on an opening dialog cannot decide anything. Reject
         focuses its reason box, where Enter inserts a newline. */
      initialFocusRef={copy.asksForReason ? reasonRef : cancelRef}
    >
      <p className="text-ink-muted text-base">{copy.lead}</p>

      {/*
       * The dialog names the transaction it is about. "Are you sure?" is not a
       * confirmation of anything: with twenty rows on screen and the row's own
       * buttons now hidden behind a backdrop, the reference and the amount are
       * what let a reviewer check they pressed the button they meant to.
       */}
      <dl className={`${SUBPANEL_CLASS} flex items-center justify-between gap-4 px-4 py-3`}>
        <div className="min-w-0">
          <dt className="label-caps">Reference</dt>
          <dd className="text-ink mt-1 truncate font-mono text-sm font-medium">
            {transaction.reference}
          </dd>
        </div>
        <div className="text-right">
          <dt className="label-caps">Amount</dt>
          <dd className="mt-1">
            <Money amountMinor={transaction.amountMinor} currency={transaction.currency} />
          </dd>
        </div>
      </dl>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        {copy.asksForReason && (
          <Field htmlFor={reasonId} label="Reason" hint={copy.hint} required className="gap-1">
            <textarea
              ref={reasonRef}
              id={reasonId}
              rows={3}
              className={TEXTAREA_CLASS}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-describedby={fieldDescriptionIds(reasonId, { hint: true })}
            />
          </Field>
        )}

        <div className="flex items-center justify-end gap-2">
          {/* Cancel first in the DOM, so Tab reaches the reversible action
              before the irreversible one. */}
          <Button ref={cancelRef} variant="secondary" onClick={onDismiss}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={decision === 'reject' ? 'danger' : 'primary'}
            disabled={incomplete}
          >
            {copy.confirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
