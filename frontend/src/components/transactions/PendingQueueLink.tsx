import { Link } from 'react-router-dom';
import type { TransactionStatsQuery } from '../../api/types';
import { cx } from '../../lib/cx';
import { useTransactionStats } from '../../queries/useTransactionStats';
import { ClockIcon } from '../ui/icons';

/**
 * The header's pending count, and the header's only destination.
 *
 * ── WHY UNFILTERED ─────────────────────────────────────────────────────────
 * It asks the stats endpoint for the whole queue, not for whatever the
 * dashboard happens to be filtered to. The header is chrome: it is on screen on
 * the detail page and the create form too, where "the current filter" does not
 * exist, and a number that shrank because the reviewer typed into a search box
 * would be describing the search rather than the backlog. The strip above the
 * table is the one that follows the filters; this is the standing total.
 *
 * It is still the same query hook and the same cache. With no filters active
 * this is literally the same cache entry the dashboard strip reads, so the two
 * cannot disagree and the second mount costs no request. The module-level
 * constant keeps the key identical across renders.
 */
const WHOLE_QUEUE: TransactionStatsQuery = { search: '', status: null };

/**
 * Reserved width for the figure, so the header does not twitch sideways when
 * the count arrives or when it crosses from 99 to 100. Three tabular digits at
 * this size, which is the whole realistic range for a review queue.
 */
const COUNT_SLOT = 'tabular inline-block min-w-[1.6rem] text-right';

export function PendingQueueLink() {
  const stats = useTransactionStats(WHOLE_QUEUE);
  const pending = stats.data?.countsByStatus.PENDING;

  return (
    <Link
      to="/?status=PENDING"
      // The name says what the number means and where the link goes, because
      // "114" on its own names nothing. The API status indicator next to it
      // reports the failure case, so this control never has to apologise.
      aria-label={
        pending === undefined
          ? 'Show the transactions pending review'
          : `${pending} transactions pending review, show the pending queue`
      }
      className={cx(
        'rounded-control border-pending-line bg-pending-tint text-pending-ink',
        'focus-visible:outline-accent flex h-8 items-center gap-1.5 border px-2.5 text-xs font-semibold',
        'transition-colors hover:bg-pending-tint/60 focus-visible:outline-2 focus-visible:outline-offset-2',
      )}
    >
      <ClockIcon className="size-3.5" />
      {/* aria-hidden on the visible text: the link's own name already reads the
          same facts as a sentence, and without this a screen reader would hear
          the count twice. */}
      <span aria-hidden="true" className="flex items-center gap-1.5">
        <span className={COUNT_SLOT}>
          {/* A dotted placeholder rather than a zero while the first request is
              in flight. "0 pending" is a claim, and it is the one claim that
              would stop a reviewer opening the queue. It keeps the token's own
              colour: nothing in this app renders text lighter than the three
              ink tokens, which are the ones measured against AA. */}
          {pending ?? '···'}
        </span>
        pending
      </span>
    </Link>
  );
}
