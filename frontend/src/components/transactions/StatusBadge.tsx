import type { ComponentType } from 'react';
import type { TransactionStatus } from '../../api/types';
import { cx } from '../../lib/cx';
import { CheckIcon, ClockIcon, CrossIcon } from '../ui/icons';
import { statusLabel } from './statusLabels';

/**
 * Status is carried by three signals at once: hue, icon shape and word.
 *
 * That is not belt and braces. Roughly one man in twelve cannot reliably
 * separate the approved green from the rejected red, and this is the only
 * thing on the row that says whether money moves. In a greyscale print of an
 * audit export the hue disappears entirely and the icon plus the word carry
 * it.
 *
 * ── WHY IT IS NO LONGER A PILL ─────────────────────────────────────────────
 * It used to be a tinted, ringed chip. Twenty of those down a column is
 * twenty filled rectangles, and on a near-white page they are the loudest
 * thing in the table: the eye lands on a wall of pale green before it reaches
 * a single amount, which inverts the row's actual hierarchy. The money is the
 * hero of a transaction row and the status qualifies it.
 *
 * So the chrome goes and the three signals stay. A mark and a word, set small
 * and uppercase in the status ink, which carries the hue at 7:1 against white
 * without a fill underneath it:
 *
 *   pending-ink   #7c500f on white   6.97:1
 *   approved-ink  #006345 on white   7.32:1
 *   rejected-ink  #a12a32 on white   7.26:1
 *
 * Nothing is lost by dropping the tint, because the tint never said anything
 * the ink and the glyph were not already saying.
 */

const STATUS_CLASSES: Record<TransactionStatus, string> = {
  PENDING: 'text-pending-ink',
  APPROVED: 'text-approved-ink',
  REJECTED: 'text-rejected-ink',
};

const STATUS_ICONS: Record<TransactionStatus, ComponentType<{ className?: string }>> = {
  PENDING: ClockIcon,
  APPROVED: CheckIcon,
  REJECTED: CrossIcon,
};

export function StatusBadge({
  status,
  className,
}: {
  status: TransactionStatus;
  className?: string;
}) {
  const Icon = STATUS_ICONS[status];

  return (
    <span
      className={cx(
        'text-2xs inline-flex items-center gap-1.5 font-semibold uppercase',
        // Wider tracking than the body, because an uppercase word at 11px
        // sets tight and a status is read as a label rather than as prose.
        'tracking-[0.07em]',
        STATUS_CLASSES[status],
        className,
      )}
    >
      {/* shrink-0 so a narrow column truncates the word rather than squashing
          the glyph that is carrying the meaning for anyone who cannot use the
          hue. */}
      <Icon className="size-3.5 shrink-0" />
      {statusLabel(status)}
    </span>
  );
}
