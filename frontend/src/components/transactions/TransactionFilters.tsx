import { useRef } from 'react';
import {
  TRANSACTION_SORTS,
  TRANSACTION_STATUSES,
  type TransactionSort,
  type TransactionStatus,
} from '../../api/types';
import { cx } from '../../lib/cx';
import { Button } from '../ui/Button';
import { INLINE_CONTROL_CLASS, INPUT_SHELL_CLASS } from '../ui/controls';
import { CrossIcon, DownloadIcon, SearchIcon } from '../ui/icons';
import { Select, type SelectOption } from '../ui/Select';
import { Spinner } from '../ui/Spinner';
import { statusLabel } from './statusLabels';

/**
 * Counts for the segmented control, one per segment plus the total.
 *
 * ── WHY THIS IS NOT THE STRIP'S STATS OBJECT ───────────────────────────────
 * The summary band reads stats for the set the user is looking at, status
 * filter included, and the server quite correctly returns zero for the two
 * statuses that filter excludes. Put those numbers on the segments and the
 * moment a reviewer clicks Pending the control would read "Approved 0,
 * Rejected 0", which is false and is exactly the number they clicked away
 * from. So the segments are counted over the SEARCH only; see DashboardPage
 * for the second query, which is the same cache entry whenever no status is
 * set.
 *
 * Undefined while the first request is in flight. A segment then renders its
 * label alone rather than a zero, because "Pending 0" is a claim and it is
 * the one claim that would stop a reviewer opening the queue.
 */
export interface StatusCounts {
  all: number;
  byStatus: Record<TransactionStatus, number>;
}

interface TransactionFiltersProps {
  /** The immediate input value. Debouncing happens in the owning hook, not here. */
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  status: TransactionStatus | null;
  onStatusChange: (status: TransactionStatus | null) => void;
  sort: TransactionSort | null;
  onSortChange: (sort: TransactionSort | null) => void;
  hasActiveFilters: boolean;
  onClear: () => void;
  /** True while the typed term has not reached the server yet. */
  searchPending: boolean;
  /** Undefined until the counts land. */
  counts: StatusCounts | undefined;
  /** Rows on this page, and rows in the filtered set. Undefined while loading. */
  rowsShown: number | undefined;
  rowsTotal: number | undefined;
  /** Starts the CSV export of the set these filters describe. */
  onExport: () => void;
  /** True while the export is in flight. */
  exporting: boolean;
  /**
   * False before the first list response. Exporting a set the page cannot yet
   * describe is a reviewer downloading a file without knowing what is in it.
   */
  canExport: boolean;
}

const SORT_LABELS: Record<TransactionSort, string> = {
  'createdAt:desc': 'Newest first',
  'createdAt:asc': 'Oldest first',
};

/**
 * null is the default order, meaning no sort parameter at all. It is an option
 * in the list rather than an empty string sentinel, which is what the generic
 * Select buys: the union reaches onSortChange without a guard in between.
 */
const SORT_OPTIONS: ReadonlyArray<SelectOption<TransactionSort | null>> = [
  { value: null, label: 'Default order' },
  ...TRANSACTION_SORTS.map((value) => ({ value, label: SORT_LABELS[value] })),
];

/** null means "no status parameter", which is not the same as an empty status. */
const STATUS_OPTIONS: ReadonlyArray<{ value: TransactionStatus | null; label: string }> = [
  { value: null, label: 'All' },
  ...TRANSACTION_STATUSES.map((status) => ({ value: status, label: statusLabel(status) })),
];

/**
 * The toolbar. Status is a segmented control rather than a dropdown because a
 * reviewer switches between all and pending constantly, and a one-click toggle
 * that also shows the current state at a glance beats a two-click menu that
 * hides it.
 *
 * ── WHY THE COUNTS ARE ON THE SEGMENTS ─────────────────────────────────────
 * "Pending 126" turns the filter from a control into a readout: the reviewer
 * learns the shape of the queue without clicking anything, and learns what a
 * click would cost them before they spend it. The figures already exist in
 * the stats query the band uses, so this is information the page had and was
 * throwing away.
 */
export function TransactionFilters({
  searchInput,
  onSearchInputChange,
  status,
  onStatusChange,
  sort,
  onSortChange,
  hasActiveFilters,
  onClear,
  searchPending,
  counts,
  rowsShown,
  rowsTotal,
  onExport,
  exporting,
  canExport,
}: TransactionFiltersProps) {
  const searchRef = useRef<HTMLInputElement>(null);

  function clearSearch() {
    onSearchInputChange('');
    /*
     * Focus goes back to the field, not to <body>. The clear button unmounts
     * the moment the value is empty, so a keyboard user who activated it would
     * otherwise lose their place in the toolbar entirely. Putting them in the
     * input they just cleared is also where they most likely want to be.
     */
    searchRef.current?.focus();
  }

  function countFor(option: TransactionStatus | null): number | undefined {
    if (counts === undefined) return undefined;
    return option === null ? counts.all : counts.byStatus[option];
  }

  return (
    // Gutters match the table's cells below, so the search field's left edge
    // and the reference column's first character sit on one vertical line.
    <div className="border-line flex flex-col gap-2.5 border-b px-4 py-2.5 lg:flex-row lg:items-center">
      <div className="relative min-w-0 flex-1 lg:max-w-sm">
        {/* The visible label would duplicate the placeholder and the icon in a
            toolbar this dense, so it is attached but visually hidden. */}
        <label htmlFor="search" className="sr-only">
          Search transactions
        </label>
        <SearchIcon className="text-ink-soft pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
        <input
          ref={searchRef}
          id="search"
          type="search"
          className={cx(
            INPUT_SHELL_CLASS,
            /*
             * Both paddings are constant, including the 3.5rem on the right
             * that holds the spinner and the clear button. Sizing the padding
             * to whichever of them happens to be showing would move the
             * caret and the placeholder as the user types, which is the one
             * thing a search field must never do.
             */
            'pr-14 pl-8',
            // The browser's own clear affordance is suppressed: it is drawn by
            // the OS, ignores every token in this app, and would sit beside the
            // one below saying the same thing twice.
            '[&::-webkit-search-cancel-button]:appearance-none',
          )}
          placeholder="Search reference or description"
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || searchInput === '') return;
            // Escape clears, which is what a native type="search" does where it
            // is implemented. Doing it here gives the keyboard the same
            // one-gesture clear the button gives the mouse, on every browser.
            event.preventDefault();
            clearSearch();
          }}
          aria-describedby="search-hint"
        />
        <p id="search-hint" className="sr-only">
          Matches the reference or the description, case insensitive. Results update as you type.
          Press Escape to clear.
        </p>

        {/* One slot for both adornments, so they cannot overlap each other and
            the reserved padding above covers them whichever is present. */}
        <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center">
          {searchPending ? <Spinner className="text-ink-soft mr-1 size-3.5" /> : null}
          {searchInput === '' ? null : (
            <button
              type="button"
              // A real button, so it is in the tab order and answers Enter and
              // Space. A clear affordance only the mouse can reach is not one.
              onClick={clearSearch}
              aria-label="Clear search"
              className={INLINE_CONTROL_CLASS}
            >
              <CrossIcon className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* A real group of real buttons with aria-pressed, so the current
            filter is exposed to assistive tech and not just coloured in. */}
        <div
          role="group"
          aria-label="Filter by status"
          /*
           * p-0.5 around h-9 segments makes the group exactly 40px, the same
           * as the search field and the order select beside it, so the toolbar
           * sits on one baseline and every segment clears a touch target.
           *
           * flex-wrap, because the four segments carry counts now and at 375px
           * the four of them together are 368px against a 303px measure, which
           * gave the whole page a horizontal scrollbar. The alternatives were
           * dropping the counts on a phone, which is the one thing the
           * direction asks these chips to show, or shrinking them below a
           * touch target. Wrapping to two rows costs 40px of height on the one
           * width where the toolbar is stacked anyway.
           */
          className="border-line-strong bg-surface-muted rounded-control flex max-w-full flex-wrap items-center gap-0.5 border p-0.5"
        >
          {STATUS_OPTIONS.map((option) => {
            const selected = option.value === status;
            const count = countFor(option.value);
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={selected}
                onClick={() => onStatusChange(option.value)}
                className={cx(
                  'rounded-[0.3rem] flex h-9 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors',
                  selected
                    ? 'bg-surface text-ink border-line border'
                    : 'text-ink-muted hover:text-ink hover:bg-surface/70 border border-transparent',
                )}
              >
                {option.label}
                {count === undefined ? null : (
                  <>
                    {/*
                     * Tabular and one step quieter than the label, so the
                     * segment reads as "a filter, and this is what it holds"
                     * rather than as two competing pieces of text.
                     */}
                    <span
                      aria-hidden="true"
                      className={cx(
                        'tabular text-2xs',
                        selected ? 'text-ink-muted' : 'text-ink-soft',
                      )}
                    >
                      {count}
                    </span>
                    {/* The bare figure is hidden and spoken as a phrase
                        instead: "Pending, 126 transactions" is a sentence,
                        where "Pending 126" is two unattached nodes. */}
                    <span className="sr-only">, {count} transactions</span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <label htmlFor="sort" className="sr-only">
          Order
        </label>
        <Select
          id="sort"
          label="Order"
          options={SORT_OPTIONS}
          value={sort}
          onChange={onSortChange}
        />

        <Button variant="ghost" onClick={onClear} disabled={!hasActiveFilters}>
          Clear
        </Button>
      </div>

      {/*
       * The readout and the export sit together at the far end, and that
       * pairing is the point: the sentence reads "15 of 500 rows, Export",
       * so the control is next to the only statement on the page of what it
       * will produce. An export button parked anywhere else is a button whose
       * scope the reviewer has to infer.
       */}
      <div className="flex items-center gap-3 lg:ml-auto lg:pl-2">
        {/*
         * The row readout.
         *
         * It answers "how much of this am I looking at" at the top of the
         * list rather than only at the bottom of it, which matters on a 500
         * row queue where the pagination footer is a scroll away. It is not a
         * duplicate of that footer: this says how many rows are on screen
         * now, where the footer says which slice of the total they are.
         *
         * No live region here. The list already owns one that announces the
         * result count on every change, and a second one would say the same
         * thing twice.
         *
         * Hidden below lg, where the toolbar stacks and the space is worth
         * more to the controls. Nothing is lost there: the pagination footer
         * carries the same arithmetic in full, and on a phone it is a short
         * scroll away rather than a screenful.
         */}
        <p className="text-ink-soft hidden text-xs lg:block">
          {rowsShown === undefined || rowsTotal === undefined ? null : (
            <>
              <span className="tabular text-ink-muted font-medium">{rowsShown}</span> of{' '}
              <span className="tabular text-ink-muted font-medium">{rowsTotal}</span> rows
            </>
          )}
        </p>

        <Button
          variant="secondary"
          onClick={onExport}
          loading={exporting}
          disabled={!canExport}
          /*
           * The name says what the file will contain, not just "Export".
           * Every filter on this toolbar changes the answer, and a reviewer
           * who has filtered to the pending queue should not have to guess
           * whether the button respects that. The visible label stays short
           * because the readout beside it is already saying the number.
           */
          aria-label={
            rowsTotal === undefined
              ? 'Export the filtered transactions as CSV'
              : `Export ${rowsTotal} filtered transactions as CSV`
          }
        >
          <DownloadIcon className="size-3.5" />
          Export
        </Button>
      </div>
    </div>
  );
}
