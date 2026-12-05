/**
 * One description of the table's columns, shared by the table and by its
 * loading skeleton.
 *
 * The skeleton is not a spinner and not a generic set of grey bars: it renders
 * the real header and rows of the real width, so the first paint and the loaded
 * paint are the same shape and nothing shifts when data arrives. Keeping the
 * column definition in one module is what makes that true by construction
 * rather than by somebody remembering to update two files.
 */
export interface TransactionColumn {
  key: string;
  /** Empty when a visible heading would only repeat what the cells show. */
  label: string;
  /** Names a column whose `label` is empty, for assistive tech only. */
  srLabel?: string;
  /** Applied to the header cell and the matching body cell. */
  align: 'left' | 'right';
  widthClass: string;
  /** Width of the placeholder bar in the skeleton row. */
  skeletonClass: string;
}

export const TRANSACTION_COLUMNS: readonly TransactionColumn[] = [
  {
    key: 'reference',
    label: 'Reference',
    align: 'left',
    /*
     * Widened from 10rem to hold the copy control that appears beside the
     * reference on hover and focus. The width is declared here and the table is
     * table-fixed, so the control appearing and disappearing cannot change the
     * column: the slot is paid for on every row, occupied or not, and the
     * reference never reflows under the pointer.
     */
    widthClass: 'w-[11.5rem]',
    skeletonClass: 'w-28',
  },
  {
    key: 'amount',
    label: 'Amount',
    align: 'right',
    /*
     * Wide enough for a grouped amount well past 2^53 without wrapping: the
     * largest amount the contract can carry is twenty-five characters, which
     * at 14px semibold tabular is about 212px, plus the fixed slot the
     * currency code sits in.
     *
     * Trimmed from 16rem. The money column had more room than any amount in
     * the seeded set needs, and the 24px came out of the description, which
     * is the column that was actually short.
     */
    widthClass: 'w-[14.5rem]',
    skeletonClass: 'w-24',
  },
  {
    key: 'status',
    label: 'Status',
    align: 'left',
    widthClass: 'w-[7.5rem]',
    skeletonClass: 'w-20',
  },
  {
    // No width: the description absorbs the leftover space and truncates.
    key: 'description',
    label: 'Description',
    align: 'left',
    widthClass: 'w-full max-w-0',
    skeletonClass: 'w-3/5',
  },
  {
    key: 'created',
    label: 'Created',
    align: 'left',
    widthClass: 'w-[8.5rem]',
    skeletonClass: 'w-24',
  },
  {
    key: 'actions',
    label: '',
    srLabel: 'Decision',
    align: 'right',
    /*
     * Fixed, and wide enough for both buttons, because the cell is empty on
     * every decided row. A column sized to its content would be one width on a
     * page of pending transactions and another on a page of approved ones, so
     * the whole table would reflow while the reviewer pages through it. With
     * table-fixed and a declared width it cannot: the buttons appear and
     * disappear inside a column that never moves.
     */
    widthClass: 'w-[9.5rem]',
    skeletonClass: 'w-20',
  },
  {
    key: 'open',
    label: '',
    srLabel: 'Open transaction',
    align: 'right',
    widthClass: 'w-9',
    skeletonClass: 'w-3',
  },
];

/**
 * table-fixed, so the columns keep the widths declared above instead of being
 * sized by their content. Without it a single long description stretches the
 * table past the panel and the created date scrolls out of sight.
 *
 * border-separate rather than collapse: a collapsed border disappears under a
 * sticky header, which is where this table's header lives.
 */
/**
 * min-w-[72rem] is the floor, and it is what makes the fixed widths above
 * safe. They sum to 56.25rem of furniture, so on a 1024px window the
 * description column was squeezed to about thirty pixels and every row read
 * "A…", "M…", "T…". Below the floor the container scrolls sideways instead,
 * which keeps every column at a width it can actually be read at. A dense
 * financial table that scrolls is a normal thing; one whose main text column
 * has collapsed to a single character is not.
 */
export const TABLE_CLASS =
  'w-full min-w-[72rem] table-fixed border-separate border-spacing-0 text-sm';

/*
 * The header is a tinted band with a strong rule under it, not a row that
 * happens to be bold. It is the one piece of furniture in the table, and it
 * has to stay legible as a boundary while the rows scroll under it.
 *
 * `top-[3.8125rem]`, not `top-0`. The table is in the page's own flow now
 * rather than in a scroll window of its own, so the headings stick against
 * the viewport, and the viewport's top is already occupied by the app header.
 * Sticking at 0 would park the column names underneath it.
 *
 * 3.8125rem is 61px: the header's `h-15` plus its one pixel of bottom border.
 * The border matters, which is why this is not a round 60. At 60 the heading
 * band comes to rest one pixel high and its own fill paints over the header's
 * hairline, so the line under the header disappears for as long as the user
 * is scrolled, which reads as a rendering fault rather than as a decision.
 *
 * The fill is nearly opaque with a blur behind it, because rows pass directly
 * under this band and a translucent heading over a reference number is
 * unreadable for the moment it takes to scroll past.
 *
 * px-4 rather than px-3 throughout: the table is 110px wider than it was, and
 * spending that on the gutters rather than entirely on the description column
 * is what keeps a dense table from reading as cramped.
 */
export const HEAD_CELL_CLASS =
  'label-caps border-line-strong bg-surface-muted/95 sticky top-[3.8125rem] z-10 border-b px-4 py-2 backdrop-blur-sm';

/*
 * py-2.5 on a 13px line box makes a 40px row.
 *
 * It was py-2, which gave 36. Four pixels a row sounds like nothing and is
 * not: the money figure sits at 14px semibold and is the heaviest ink in the
 * table, and at 36px it was touching the rules above and below it, so a
 * column of amounts read as a solid block rather than as separate figures.
 * 40 is still well inside dense (a default table row is 56) and it is what
 * lets the hairlines do their work of separating rather than merely existing.
 */
export const BODY_CELL_CLASS = 'border-line border-b px-4 py-2.5';

/**
 * The marker down the left edge of a row still waiting for a decision.
 *
 * An inset box-shadow on the first cell rather than a border, because a
 * border would be part of the table's own grid and would shift every cell in
 * the row by two pixels when it appeared. The shadow paints inside the cell
 * and moves nothing.
 *
 * This is one of the five places the accent is allowed: the mark, the primary
 * action, the current page, focus, and here. It marks the rows that are the
 * entire reason the screen exists, and because it is the only accent in the
 * table body a reviewer can find the actionable rows in a page of fifty
 * without reading a word.
 */
export const PENDING_MARKER_CLASS = 'shadow-[inset_2px_0_0_var(--color-accent)]';
