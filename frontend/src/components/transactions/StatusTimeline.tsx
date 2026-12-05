import type { StatusHistoryEntry, TransactionStatus } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/datetime';
import { SUBPANEL_CLASS } from '../ui/surfaces';
import { StatusBadge } from './StatusBadge';
import { statusLabel } from './statusLabels';

/**
 * The audit trail, oldest first, exactly as the API returns it. There is no
 * client side re-sorting: the server's order is the record of what happened,
 * and quietly reordering an audit trail in the UI is how people stop trusting
 * the audit trail.
 *
 * It is built as a sequence rather than a list of lines. Each entry leads with
 * its timestamp, in tabular figures at a fixed offset so the times form a
 * readable column, then states the transition, then gives the reason its own
 * block. A reason is the only free text in this system and the only thing that
 * explains a decision a week later, so it is not a trailing clause.
 */

const DOT_CLASSES: Record<TransactionStatus, string> = {
  PENDING: 'bg-pending-line ring-pending-tint',
  APPROVED: 'bg-approved-ink ring-approved-tint',
  REJECTED: 'bg-rejected-ink ring-rejected-tint',
};

export function StatusTimeline({ entries }: { entries: StatusHistoryEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-ink-muted text-base">No status changes recorded yet.</p>;
  }

  return (
    <ol className="flex flex-col">
      {entries.map((entry, index) => {
        // The rail is drawn per entry rather than on the list, so it stops at
        // the last dot instead of trailing past the end of the history.
        const isLast = index === entries.length - 1;

        return (
          <li key={entry.id} className="grid grid-cols-[0.625rem_minmax(0,1fr)] gap-x-3.5">
            <div className="relative flex justify-center" aria-hidden="true">
              <span
                className={cx(
                  'mt-1 size-2.5 shrink-0 rounded-full ring-4',
                  DOT_CLASSES[entry.toStatus],
                )}
              />
              {isLast ? null : <span className="bg-line absolute top-6 bottom-0 w-px" />}
            </div>

            <div className={cx('min-w-0', isLast ? 'pb-0' : 'pb-6')}>
              <time dateTime={entry.createdAt} className="text-ink-soft tabular block text-xs">
                {formatDateTime(entry.createdAt)}
              </time>

              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {entry.fromStatus === null ? (
                  <span className="text-ink-muted text-base">Created as</span>
                ) : (
                  <>
                    <span className="text-ink-muted text-base">
                      {statusLabel(entry.fromStatus)}
                    </span>
                    <span className="text-ink-soft" aria-hidden="true">
                      &rarr;
                    </span>
                    <span className="sr-only">changed to</span>
                  </>
                )}
                <StatusBadge status={entry.toStatus} />
              </div>

              {entry.reason === null ? null : (
                <p className={cx(SUBPANEL_CLASS, 'text-ink mt-2.5 px-3 py-2 text-sm')}>
                  {/* The word carries the meaning for a screen reader; the
                      block carries it visually, so it is not printed twice. */}
                  <span className="sr-only">Reason: </span>
                  {entry.reason}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
