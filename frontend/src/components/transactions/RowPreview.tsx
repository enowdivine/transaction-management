import { useLayoutEffect, useRef, useState } from 'react';
import type { Transaction } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/datetime';
import { formatElapsed } from '../../lib/duration';
import { POPOVER_CLASS } from '../ui/surfaces';

/**
 * The panel a row reveals on hover and on focus-within.
 *
 * ── WHAT IT SHOWS, AND WHAT IT CANNOT ──────────────────────────────────────
 * Two things, not three. The full description, which the column truncates, and
 * a time: how long a pending transaction has been waiting, or how long ago a
 * decided one was decided.
 *
 * The third thing asked for was the decision reason from the latest history
 * entry, and it is NOT here, because it is not on the list payload. Only
 * GET /api/transactions/:id carries statusHistory, so showing the reason from
 * the list would mean one request per hovered row: twenty requests to scan a
 * page, a hundred and twenty for a reviewer moving down the queue with the
 * mouse, and every one of them racing the pointer. That is an N+1 bought with
 * the user's latency, and it is a worse trade than leaving the reason out.
 *
 * The fix belongs on the server: add the latest entry's reason to the list item
 * (`latestDecisionReason: string | null`, alongside the `allowedTransitions`
 * the list already computes per row). It is one join the server does once, and
 * this panel would then render it with no further client work.
 *
 * `updatedAt` is what stands in for now. It is on the payload, and on a decided
 * transaction it is the moment the decision landed, so "Decided 3 days ago" is
 * real information about the decision rather than a placeholder.
 */

/**
 * The tallest the panel gets: description over two lines plus the time line
 * plus padding. Used only to decide which way to open, so a few pixels out
 * simply biases the flip slightly and never clips anything.
 */
const PREVIEW_MAX_HEIGHT = 128;

type Placement = 'below' | 'above';

/**
 * Opens downwards unless the row is too close to the bottom of the space the
 * panel has, in which case it opens upwards.
 *
 * ── WHAT "THE BOTTOM" MEANS ────────────────────────────────────────────────
 * Two things can cut the panel off, and the nearer one wins: the list's own
 * container, if it clips, and the window. The list used to be a fixed scroll
 * window, so the container was always the nearer of the two and the window
 * could be ignored; now the list sits in the page's flow and the window is
 * usually the one that matters. Taking the minimum of the two is correct
 * either way and does not have to know which arrangement it is in.
 */
function measurePlacement(anchor: HTMLElement): Placement {
  const boundary = anchor.closest('[data-row-preview-boundary]');
  const limit =
    boundary === null
      ? window.innerHeight
      : Math.min(boundary.getBoundingClientRect().bottom, window.innerHeight);
  const room = limit - anchor.getBoundingClientRect().bottom;
  return room >= PREVIEW_MAX_HEIGHT ? 'below' : 'above';
}

export function RowPreview({ transaction }: { transaction: Transaction }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement>('below');

  /*
   * Layout effect, not a plain effect: it runs after the DOM is in place and
   * before the browser paints, so a panel that has to flip upwards is never
   * seen pointing the wrong way. The component only mounts while the row is
   * revealed, so this measures once per reveal rather than on every render.
   */
  useLayoutEffect(() => {
    const anchor = panelRef.current?.parentElement;
    if (anchor === undefined || anchor === null) return;
    setPlacement(measurePlacement(anchor));
  }, []);

  /*
   * Status, not allowedTransitions, is the right question here. The buttons ask
   * what the server permits, because that is about acting; this line describes
   * what the transaction currently is, and "still waiting" is exactly what
   * PENDING means.
   */
  const pending = transaction.status === 'PENDING';
  const timestamp = pending ? transaction.createdAt : transaction.updatedAt;
  const elapsed = formatElapsed(timestamp);

  return (
    <div
      ref={panelRef}
      /*
       * Hidden from assistive tech on purpose, and nothing is lost by it. The
       * description in the cell behind this panel is complete in the DOM and
       * only truncated by CSS, so a screen reader already reads all of it, and
       * the row's <time> already carries the ISO timestamp this panel phrases.
       * The pending wait is spoken from the row itself, in the created column.
       * Announcing it twice is the only thing exposing this panel would add.
       */
      aria-hidden="true"
      className={cx(
        POPOVER_CLASS,
        'absolute left-0 z-20 w-[26rem] max-w-[min(26rem,calc(100vw-6rem))] p-2.5',
        // Positioned off the row's own box, so it travels with the row while
        // the table scrolls and needs no listener to stay put.
        placement === 'below' ? 'top-full mt-1' : 'bottom-full mb-1',
      )}
    >
      <p className="label-caps">Description</p>
      {/* Three lines at most, then it clamps: this is a preview, and the detail
          page is one click away for anything longer. */}
      <p className="text-ink mt-0.5 line-clamp-3 text-xs break-words">
        {transaction.description ?? 'No description'}
      </p>

      <p className="border-line text-ink-muted mt-2 border-t pt-2 text-xs">
        {elapsed === null ? (
          // An unparseable timestamp gets the raw value rather than a confident
          // wrong duration.
          <>Created {formatDateTime(transaction.createdAt)}</>
        ) : pending ? (
          <>
            Waiting <span className="text-pending-ink font-semibold">{elapsed}</span> for a decision
          </>
        ) : (
          <>
            Decided <span className="text-ink font-semibold">{elapsed}</span> ago
          </>
        )}
      </p>
    </div>
  );
}
