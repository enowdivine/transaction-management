import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DecisionDialog } from '../components/transactions/DecisionDialog';
import { Money } from '../components/transactions/Money';
import { StatusBadge } from '../components/transactions/StatusBadge';
import { statusLabel } from '../components/transactions/statusLabels';
import { StatusTimeline } from '../components/transactions/StatusTimeline';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { CopyButton } from '../components/ui/CopyButton';
import { EmptyState } from '../components/ui/EmptyState';
import { AlertIcon, SearchIcon } from '../components/ui/icons';
import { PageHeader, PAGE_TITLE_SMALL_CLASS } from '../components/ui/PageHeader';
import { Spinner } from '../components/ui/Spinner';
import { PANEL_CLASS, PANEL_HEAD_CLASS } from '../components/ui/surfaces';
import { cx } from '../lib/cx';
import { formatDateTime } from '../lib/datetime';
import { getErrorMessages, isNotFoundError } from '../lib/errors';
import { useDecision, type Decision } from '../queries/useDecision';
import { useTransaction } from '../queries/useTransaction';

/**
 * One transaction, and its audit trail beside it.
 *
 * ── THE SHAPE OF THE PAGE ──────────────────────────────────────────────────
 * Masthead, rule, two columns. The transaction itself, which is a reference, an
 * amount and a status, is the page's subject and sits directly on the canvas at
 * display size, exactly as the dashboard's figures do. The records about it,
 * which are the remaining fields and the history, are objects and are given
 * surfaces.
 *
 * The previous version put all of it inside one card, which meant the amount,
 * the transaction ID and the panel heading were all the same kind of thing
 * visually. Boxing the subject of a page alongside its details is the
 * hierarchy inverted, and it is why this screen used to read as a form.
 *
 * Two columns on a wide screen rather than one narrow stack: the transaction
 * is a dozen facts and the history is a sequence, and reading one against the
 * other is the whole job. Stacked, the history starts below the fold on the
 * only screen where there was room for both.
 *
 * What the page does NOT repeat matters as much. The currency belongs to the
 * amount and is printed with it, so there is no currency field. `updatedAt` is
 * by definition the timestamp of the newest history entry, so it is not a
 * field either; `createdAt` is kept, because the age of a transaction is what
 * a reviewer judges a queue by and it should not require reading to the top of
 * a timeline to find.
 */
export function TransactionDetailPage() {
  // The route guarantees the param; an empty id still disables the query rather
  // than firing a request for "".
  const { id = '' } = useParams<{ id: string }>();
  const query = useTransaction(id);

  /*
   * The same hook the table rows use, so there is one path from a click to the
   * API: identical invalidation, identical 409 handling. The page takes the
   * decision through the same confirmation dialog as the table for the same
   * reason, which is that approving a payment should take two deliberate acts
   * wherever it is done.
   */
  const decision = useDecision(id);
  const [confirming, setConfirming] = useState<Decision | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const transaction = query.data;

  // The server's own account of what is still possible, as on the table row.
  const canApprove = transaction?.allowedTransitions.includes('APPROVED') ?? false;
  const canReject = transaction?.allowedTransitions.includes('REJECTED') ?? false;
  const decidable = canApprove || canReject;

  function confirm(reason: string) {
    if (confirming === null) return;
    /*
     * Focus moves before the dialog unmounts. It cannot go back to the button
     * that opened the dialog: that button is disabled while the request is in
     * flight and gone entirely once the decision lands, and focus left on
     * either ends up on <body>. The reference heading is the top of the thing
     * being decided, so the reviewer keeps their place.
     */
    headingRef.current?.focus();
    decision.decide(confirming, reason);
    setConfirming(null);
  }

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="text-xs">
      <Link to="/" className="text-ink-muted hover:text-accent underline-offset-2 hover:underline">
        Transactions
      </Link>
      <span className="text-ink-soft mx-1.5" aria-hidden="true">
        /
      </span>
      <span className="text-ink font-mono font-medium">{transaction?.reference ?? id}</span>
    </nav>
  );

  return (
    <div>
      {transaction === undefined ? (
        // The breadcrumb stays on the page in every state: a reviewer who
        // landed on a broken id still needs the way back, and it is the only
        // navigation this route has.
        <>
          {breadcrumb}
          <div className={`${PANEL_CLASS} mt-4`}>
            {query.isError ? (
              isNotFoundError(query.error) ? (
                // A 404 is not a failure to recover from, it is an answer: this
                // transaction does not exist, so offer navigation, not a retry.
                <EmptyState
                  icon={SearchIcon}
                  title="Transaction not found"
                  description="No transaction exists with this id. It may never have existed, or the link may be truncated."
                  action={
                    <Link to="/">
                      <Button variant="secondary">Back to transactions</Button>
                    </Link>
                  }
                />
              ) : (
                <EmptyState
                  icon={AlertIcon}
                  title="Could not load this transaction"
                  description={getErrorMessages(query.error).join(' ')}
                  action={
                    <Button
                      variant="secondary"
                      onClick={() => void query.refetch()}
                      loading={query.isFetching}
                    >
                      Try again
                    </Button>
                  }
                />
              )
            ) : (
              <p
                role="status"
                aria-live="polite"
                className="text-ink-muted flex items-center justify-center gap-2 px-6 py-14 text-sm"
              >
                <Spinner className="size-4" />
                Loading transaction
              </p>
            )}
          </div>
        </>
      ) : (
        <>
          <PageHeader
            eyebrow={breadcrumb}
            title={
              /*
               * The reference names the record and the status qualifies it, so
               * they share a line. The badge used to sit alone at the far right
               * of a 1264px masthead, a 90px object separated from the thing it
               * describes by a thousand pixels of nothing.
               */
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex items-center gap-1">
                  <h2
                    ref={headingRef}
                    id="transaction-heading"
                    // Out of the tab order, but focusable, so a completed
                    // decision can hand focus back to a stable element.
                    tabIndex={-1}
                    className={`${PAGE_TITLE_SMALL_CLASS} font-mono`}
                  >
                    {transaction.reference}
                  </h2>
                  <CopyButton
                    value={transaction.reference}
                    label={`reference ${transaction.reference}`}
                  />
                </div>
                <StatusBadge status={transaction.status} />
                {/* A quiet refresh indicator: a background refetch should not
                    move the layout or hide the data being refreshed. */}
                {query.isFetching ? (
                  <span className="text-ink-soft text-2xs flex items-center gap-1.5">
                    <Spinner className="size-3" />
                    Refreshing
                  </span>
                ) : null}
              </div>
            }
          >
            {/*
             * The amount and the decision on it, on one line, at opposite ends
             * of the measure. The reviewer's eye is on the figure; the controls
             * that act on it belong on the same optical line, not stacked in a
             * corner above it and not in a panel of their own further down.
             *
             * items-end so the buttons sit on the amount's baseline rather than
             * floating level with the top of a 42px figure.
             */}
            <div className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
              <div className="min-w-0">
                <p>
                  <Money
                    amountMinor={transaction.amountMinor}
                    currency={transaction.currency}
                    variant="hero"
                  />
                </p>
                <p className="text-ink-muted mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs">
                  {/* The integer is kept in the open, directly under the figure
                      it produced: in a reconciliation dispute this is the value
                      of record, and it is what goes into an API call, so it is
                      copyable rather than decorative. */}
                  <span className="tabular font-mono">{transaction.amountMinor}</span>
                  minor units
                  <CopyButton value={transaction.amountMinor} label="amount in minor units" />
                </p>
              </div>

              {decidable ? (
                // Full width on a phone, where the pair becomes the page's
                // main action and a thumb has to land on it; back to natural
                // width beside the amount once there is room for both.
                <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0 sm:pb-5">
                  {canApprove ? (
                    <Button
                      className="flex-1 sm:flex-none"
                      variant="secondary"
                      onClick={() => setConfirming('approve')}
                      loading={decision.isDeciding && decision.decision === 'approve'}
                      disabled={decision.isDeciding}
                      aria-haspopup="dialog"
                      aria-expanded={confirming === 'approve'}
                    >
                      Approve
                    </Button>
                  ) : null}
                  {canReject ? (
                    <Button
                      className="flex-1 sm:flex-none"
                      variant="danger"
                      onClick={() => setConfirming('reject')}
                      loading={decision.isDeciding && decision.decision === 'reject'}
                      disabled={decision.isDeciding}
                      aria-haspopup="dialog"
                      aria-expanded={confirming === 'reject'}
                    >
                      Reject
                    </Button>
                  ) : null}
                </div>
              ) : (
                // One quiet line, read with the badge beside the reference. A
                // decided transaction does not need a panel to announce that
                // there is nothing to do.
                <p className="text-ink-muted text-xs sm:shrink-0 sm:pb-6">
                  No further decision is possible.
                </p>
              )}
            </div>
          </PageHeader>

          {/* Full width, above the two columns: a decision outcome is about the
              transaction, not about either of the records below. */}
          {decision.isConflict ? (
            /*
             * 409: another reviewer decided this transaction between our page
             * load and our click. It is a legitimate race, not a bug, so the
             * server's own message is shown verbatim and the mutation hook
             * has already invalidated this transaction, which means the badge
             * and the timeline have repainted with whichever decision won.
             */
            <Alert
              tone="warning"
              title="Someone else decided this transaction first"
              messages={getErrorMessages(decision.error)}
              className="mt-6"
            >
              <p className="text-sm">
                This page has been refreshed, so it now shows the decision that was recorded:{' '}
                <span className="font-semibold">{statusLabel(transaction.status)}</span>.
              </p>
            </Alert>
          ) : decision.error !== null ? (
            <Alert
              tone="error"
              title={`Could not ${decision.decision === 'reject' ? 'reject' : 'approve'} this transaction`}
              messages={getErrorMessages(decision.error)}
              className="mt-6"
            >
              <Button variant="secondary" size="sm" onClick={() => decision.reset()}>
                Dismiss
              </Button>
            </Alert>
          ) : decision.isSuccess ? (
            <Alert
              tone="success"
              title={`Transaction ${transaction.status === 'APPROVED' ? 'approved' : 'rejected'}`}
              messages={['The decision and its reason are recorded in the status history.']}
              className="mt-6"
            />
          ) : null}

          {/*
           * The record takes the wider column because it holds the long
           * values, the UUID and the description. `items-start` so the shorter
           * panel keeps its own height instead of stretching to match.
           */}
          <div className="mt-7 grid items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section aria-labelledby="record-heading" className={PANEL_CLASS}>
              <div className={PANEL_HEAD_CLASS}>
                <h3 id="record-heading" className="label-caps">
                  Record
                </h3>
              </div>
              {/*
               * One column of labelled rows, not a two column grid. With three
               * fields of which two are full width, the grid left a single
               * orphan cell beside "Created" and the card read as half empty.
               * A label column at a fixed 8.5rem gives the values a shared
               * left edge instead, which is what makes a list of facts
               * scannable.
               */}
              <dl className="py-1">
                <InfoRow label="Description">
                  {transaction.description ?? <span className="text-ink-soft">None</span>}
                </InfoRow>
                <InfoRow label="Created">
                  <time dateTime={transaction.createdAt} className="tabular">
                    {formatDateTime(transaction.createdAt)}
                  </time>
                </InfoRow>
                <InfoRow label="Transaction ID" last>
                  <span className="flex items-center gap-1">
                    {/* break-all, because a UUID that overflows its column is
                        worse than one that wraps: the end of it is the half
                        people check. */}
                    <span className="font-mono text-xs break-all">{transaction.id}</span>
                    <CopyButton value={transaction.id} label="transaction ID" />
                  </span>
                </InfoRow>
              </dl>
            </section>

            <section aria-labelledby="history-heading" className={PANEL_CLASS}>
              <div className={PANEL_HEAD_CLASS}>
                <h3 id="history-heading" className="label-caps">
                  Status history
                </h3>
                {/* The count belongs in the strip with the name, the way the
                    dashboard's toolbar puts "20 of 500 rows" beside its
                    filters: it qualifies the panel rather than its first
                    entry. */}
                <p className="text-ink-soft tabular text-2xs">
                  {transaction.statusHistory.length}{' '}
                  {transaction.statusHistory.length === 1 ? 'entry' : 'entries'}
                </p>
              </div>
              <div className="px-4 py-4">
                <StatusTimeline entries={transaction.statusHistory} />
              </div>
            </section>
          </div>

          {confirming === null ? null : (
            <DecisionDialog
              decision={confirming}
              transaction={transaction}
              onConfirm={confirm}
              onDismiss={() => setConfirming(null)}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * One labelled fact. The hairline between rows is the same hairline the
 * summary band puts under each currency total and the table puts under each
 * row, so the three read as one system rather than three ways of listing
 * things.
 *
 * The rhythm is the table's: py-2.5 on a 22px line box, which is the 44px
 * row the dashboard uses, and a label column of 7.5rem rather than the 8.5
 * it was, because at the wider setting the three values started a third of
 * the way across a panel and the list read as a form. Dense, like everything
 * else in this product.
 */
function InfoRow({
  label,
  children,
  last = false,
}: {
  label: string;
  children: ReactNode;
  /** Drops the rule, so the list does not end with a line under nothing. */
  last?: boolean;
}) {
  return (
    <div
      className={cx(
        'border-line grid gap-x-4 gap-y-1 px-4 py-2.5 sm:grid-cols-[7.5rem_minmax(0,1fr)]',
        last ? null : 'border-b',
      )}
    >
      {/* pt-0.5 optically centres an 11px caps label against a 14px value: the
          two have different cap heights and aligning their boxes leaves the
          label looking high. */}
      <dt className="label-caps pt-1">{label}</dt>
      <dd className="text-ink text-base">{children}</dd>
    </div>
  );
}
