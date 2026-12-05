import { useMemo } from 'react';
import type { PaginationMeta } from '../../api/types';
import { Select, type SelectOption } from './Select';
import { pageRange } from './pageRange';

interface PaginationProps {
  meta: PaginationMeta;
  pageSizeOptions: readonly number[];
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  /** True while a fetch is in flight, to stop a double page jump. */
  busy: boolean;
}

/* 36px, not 28px. On a phone these arrows and numbers are the only way
   through five hundred transactions, and a 28px target is below every
   published minimum. */
const ARROW_CLASS =
  'rounded-control text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-accent grid size-9 place-items-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 disabled:pointer-events-none disabled:opacity-35';

function pageClass(isCurrent: boolean): string {
  return [
    'rounded-control tabular h-9 min-w-9 px-2 text-xs font-medium transition-colors',
    'focus-visible:outline-accent focus-visible:outline-2 focus-visible:outline-offset-1',
    'disabled:pointer-events-none',
    isCurrent
      ? 'bg-accent text-white'
      : 'text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-35',
  ].join(' ');
}

export function Pagination({
  meta,
  pageSizeOptions,
  onPageChange,
  onPageSizeChange,
  busy,
}: PaginationProps) {
  const { page, pageSize, total, totalPages } = meta;
  const lastPage = Math.max(totalPages, 1);
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = Math.min(page * pageSize, total);

  const sizeOptions = useMemo<SelectOption<number>[]>(
    () => pageSizeOptions.map((option) => ({ value: option, label: String(option) })),
    [pageSizeOptions],
  );

  const slots = useMemo(() => pageRange(page, lastPage), [page, lastPage]);

  return (
    /*
     * Three zones: rows-per-page, the page numbers, the range.
     *
     * The numbers are centred rather than parked at one end, because they are
     * the control a reviewer uses most on this bar and the two readings on
     * either side of them are reference, not action. `justify-between` with a
     * flexible middle keeps the numbers near the centre of the measure while
     * both ends stay pinned to the gutters the table's cells use.
     *
     * Below sm it all stacks, where centring a row of eleven targets would
     * put them further from the thumb than the left edge does.
     */
    <nav
      aria-label="Transactions pagination"
      className="border-line flex flex-col gap-2.5 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor="page-size" className="text-ink-muted text-xs">
          Rows
        </label>
        {/* The value stays a number end to end: the custom Select is generic,
            so there is no round trip through a string to parse back. */}
        <Select
          id="page-size"
          label="Rows per page"
          size="sm"
          options={sizeOptions}
          value={pageSize}
          onChange={onPageSizeChange}
        />
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {/*
         * flex-wrap and min-w-0 on the slot row, not just on its parent. The
         * slot count is constant by design (see pageRange), and at 375px the
         * widest arrangement of it came to one pixel more than the measure,
         * which was enough to give the whole page a horizontal scrollbar.
         * Letting the row wrap costs nothing in any case where it fits and
         * keeps every target at its full size in the one case where it does
         * not.
         */}
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-0.5">
          <button
            type="button"
            className={ARROW_CLASS}
            onClick={() => onPageChange(page - 1)}
            disabled={busy || page <= 1}
            aria-label="Previous page"
          >
            <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
              <path
                d="M10 3.5 5.5 8l4.5 4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          {slots.map((slot, index) =>
            slot === 'gap' ? (
              /* Text, not a button. See pageRange: an ellipsis that jumps by
                 a fixed amount lands somewhere different depending on where
                 you already were, which is a guess dressed as a control. */
              <span
                /* Keyed by the page it follows rather than by array index, so
                   the leading and trailing gaps keep stable identities as the
                   window slides and React does not reuse one for the other. */
                key={`gap-after-${String(slots[index - 1] ?? 'start')}`}
                aria-hidden="true"
                className="text-ink-soft grid size-9 place-items-center text-xs"
              >
                …
              </span>
            ) : (
              <button
                key={slot}
                type="button"
                className={pageClass(slot === page)}
                onClick={() => onPageChange(slot)}
                disabled={busy || slot === page}
                /* The current page is a link to where you already are, so it
                   is marked rather than merely coloured. Colour alone would
                   leave a screen reader with eleven identical buttons. */
                aria-current={slot === page ? 'page' : undefined}
                aria-label={`Page ${slot}`}
              >
                {slot}
              </button>
            ),
          )}

          <button
            type="button"
            className={ARROW_CLASS}
            onClick={() => onPageChange(page + 1)}
            disabled={busy || page >= lastPage}
            aria-label="Next page"
          >
            <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
              <path
                d="M6 3.5 10.5 8 6 12.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* aria-live so paging announces the new range instead of changing the
          table silently under the user. */}
      <p aria-live="polite" className="text-ink-muted text-xs">
        Showing{' '}
        <span className="tabular text-ink font-medium">
          {firstRow}
          {'–'}
          {lastRow}
        </span>{' '}
        of <span className="tabular text-ink font-medium">{total}</span>
      </p>
    </nav>
  );
}
