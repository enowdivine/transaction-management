import type { CSSProperties } from 'react';
import { CURRENCIES, type PendingCurrencyTotal, type TransactionStats } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatDate, formatDateTime } from '../../lib/datetime';
import { formatElapsed } from '../../lib/duration';
import { formatAmount } from '../../lib/money';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

/**
 * The summary band above the table.
 *
 * It answers the questions a reviewer opens this screen with, for the set they
 * are actually looking at: how many are waiting, how much is waiting, and how
 * long the oldest one has been there. It is driven by the same two filters as
 * the list, derived once in toStatsQuery, so the band and the table are two
 * readings of one set rather than two sets that happen to be on screen
 * together.
 *
 * ── WHY IT IS NOT IN A CARD ────────────────────────────────────────────────
 * It used to be, and that was the single thing most responsible for the page
 * reading flat. A card around the summary puts it on the same visual level as
 * the table below it, so the eye met two equal grey rectangles and had no
 * reason to land on either. The figures sit directly on the canvas, divided
 * from each other by vertical hairlines and closed by a horizontal one, so
 * the page reads masthead, rule, board, rule, records.
 *
 * ── THE CURRENCY BOARD ─────────────────────────────────────────────────────
 * `pendingByCurrency` is an array and it stays an array all the way to the
 * pixels. Every currency gets its own cell with its own code and its own
 * count, and nothing anywhere in this component adds two amounts together.
 *
 * The cells are laid out ACROSS, in one row, like the board over a trading
 * desk: five codes, five figures, five counts, all visible at once and
 * comparable at a glance within a currency. That arrangement is the whole
 * point of the direction. A stacked list said the same thing but read as a
 * footnote; a row of five says "these are five separate totals" in its shape
 * rather than only in the note beside the label. Nothing is hidden behind a
 * disclosure, because the one thing this band exists to prevent is a reviewer
 * walking away with a wrong idea of how much is pending.
 *
 * It is also why the pending VALUE is not set at display size like the other
 * two figures. There is no single number to set: a blended total would need
 * an exchange rate this contract does not carry, and "150,000,000" with no
 * code against a mix of XAF and USD is not a compact total, it is a made up
 * number. The board gets the band's widest slot instead, which is the honest
 * way to make a set of totals read as one of the three headline answers.
 */

/**
 * ── THE BOARD ON A PHONE ───────────────────────────────────────────────────
 * Five cells abreast needs about 7.5rem each to hold nine grouped digits at
 * 17px. At 375px the board has 20.9rem of measure, so five across would give
 * each cell 67px and the figures would either shrink below reading size or
 * truncate, and a truncated amount on a finance screen is worse than no
 * amount.
 *
 * The board therefore WRAPS rather than scrolls or shrinks. A horizontal
 * scroller would hide two of the five totals behind a gesture, which is the
 * same failure as a disclosure. Two columns at 375, three from sm, all five
 * from lg where the measure can pay for them.
 *
 * The rule between cells turns with the arrangement, because a vertical rule
 * only separates things that are side by side: below lg each cell is closed
 * by a hairline underneath it and the board reads as a ruled list, from lg it
 * is the single row of the mockup with vertical hairlines between the cells.
 */
const BOARD_CLASS = 'mt-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5';

/**
 * ── WHY THE CELL RULES ARE LIGHTER THAN THE ZONE RULES ─────────────────────
 * The band has two levels of division: three zones, and five cells inside the
 * middle one. Drawn at the same weight they read as eight equal columns, and
 * the board stops being one object. `line-soft` is the quieter rule, used
 * only for the five, and only in the single-row arrangement where the board
 * actually reads as a board. Stacked below lg the cells are separated by the
 * ordinary rule, because there is no enclosing rule for them to be
 * subordinate to.
 */

/**
 * One cell. A fixed height, so a placeholder and a real figure occupy the
 * same box and the band cannot grow when the response lands.
 *
 * 2.75rem, which is exactly its two line boxes: the 1rem line the code and
 * the count share, the 0.25rem between, and the 1.5rem line the figure sits
 * on. It was 3.5rem with the content centred in it, which left the board
 * loose beside two figures set solid and pushed the rules 12px past the
 * numbers they divide. A console's density comes from boxes that are the
 * size of their contents.
 *
 * `min-w-0` is load bearing, not tidiness. A grid item's default minimum is
 * its content, so without it the longest amount the contract can carry would
 * push the cell wider than its track and give the page a horizontal
 * scrollbar. With it the figure truncates instead, and the full value stays
 * on the cell's title and in its data attribute.
 */
const BOARD_CELL_CLASS = [
  'border-line flex h-11 min-w-0 flex-col pr-4',
  'border-b lg:border-line-soft lg:border-b-0 lg:border-l lg:pl-4',
  // The first cell of the single row starts flush with the label above it;
  // every later cell is pushed off its own rule.
  'lg:first:border-l-0 lg:first:pl-0',
].join(' ');

/**
 * Height reserved for the whole band, in every state.
 *
 * The figures load after the first paint, so without a reserve the table
 * below would jump down the page as the response lands. Every state
 * (loading, error, empty, loaded) renders inside this same box.
 *
 * The band carries no vertical padding of its own. Its parent owns the space
 * between the title, the figures and the rules that close the block.
 */
const STRIP_MIN_HEIGHT = 'min-h-[7.5rem]';

/**
 * ── THE RESERVE THAT ACTUALLY MATTERS ──────────────────────────────────────
 * The board's height is driven by how many currencies come back, which is
 * data: five today, fewer under a filter, more if the contract grows. So the
 * reserve is put on the board itself and computed from CURRENCIES rather than
 * typed in, and the skeleton and the loaded board share the exact value.
 *
 * A cell is 2.75rem tall and the cells butt up against each other, so n rows
 * of cells come to n * 2.75rem. Two columns below sm, three from sm, one row
 * from lg.
 */
const BOARD_CELL_REM = 2.75;

function boardReserveRem(columns: number): string {
  return `${Math.ceil(CURRENCIES.length / columns) * BOARD_CELL_REM}rem`;
}

/**
 * The reserve travels as custom properties rather than as generated class
 * names. Tailwind finds classes by scanning the source for literal strings,
 * so `min-h-[${n}rem]` would be a class that never gets built and a reserve
 * that silently does nothing. The classes below are literal; only the values
 * they read are computed, and they are computed from CURRENCIES, so a sixth
 * currency grows the reserve with no edit here.
 */
type CustomProperties = CSSProperties & Record<`--${string}`, string>;

const BOARD_STYLE: CustomProperties = {
  '--board-reserve': boardReserveRem(2),
  '--board-reserve-sm': boardReserveRem(3),
  '--board-reserve-lg': boardReserveRem(CURRENCIES.length),
};

const BOARD_RESERVE_CLASS =
  'min-h-[var(--board-reserve)] sm:min-h-[var(--board-reserve-sm)] lg:min-h-[var(--board-reserve-lg)]';

/**
 * The band's slots, at three widths.
 *
 * ── THE RULE THE REFLOW FOLLOWS ────────────────────────────────────────────
 * The two display figures never shrink. Three columns on a 375px screen would
 * put "126" at a size where it is no longer a headline, which would leave a
 * band that costs vertical space and earns none of it back. So they stay at
 * 42px at every width and it is the ARRANGEMENT that changes.
 *
 * - From xl: three abreast, the middle slot taking the leftover width because
 *   it holds the board rather than a single figure, the outer two fixed so
 *   the two display figures sit at the same place on the page whatever the
 *   filter does to the board between them.
 * - Below xl, down to and including 375px: two columns. The two single
 *   figures pair up on the first row and the board spans the second.
 *
 * The middle slot is placed explicitly rather than reordered, so the document
 * order stays count, value, oldest at every width and nothing depends on the
 * `order` property to be read correctly.
 */
const BAND_GRID = 'grid-cols-2 gap-x-6 xl:grid-cols-[12.5rem_minmax(0,1fr)_13rem]';

/** Placement for the slots that move. Applied to the band and its skeleton. */
const SLOT_VALUE = 'col-span-2 row-start-2 xl:col-span-1 xl:col-start-2 xl:row-start-1';
const SLOT_OLDEST = 'col-start-2 row-start-1 xl:col-start-3';

/**
 * The hairline between slots. Only at xl, because a vertical rule between
 * blocks that are stacked rather than side by side is a rule across nothing.
 *
 * The padding matches the grid's own column gap, so the rule sits midway
 * between the two zones it divides instead of hugging the one on its left.
 * It was pl-8 against a gap-x-6, which put 24px before the line and 32 after
 * and made the three zones read as slightly misaligned.
 */
const SLOT_DIVIDER = 'border-line xl:border-l xl:pl-6';

/**
 * Splits "6 months" into the figure and its unit, so the number can be set at
 * display size with the unit kept quiet beside it. That is the difference
 * between a headline and a sentence, and the oldest wait is a headline.
 *
 * formatElapsed can also return "under a minute", which has no figure in it.
 * That case is detected rather than assumed away, and the phrase is set whole
 * at the unit's own size: inventing a "1" to make the layout symmetrical would
 * be a wrong number on a finance screen.
 */
function splitElapsed(phrase: string): { figure: string | null; unit: string } {
  const space = phrase.indexOf(' ');
  if (space === -1) return { figure: null, unit: phrase };
  const head = phrase.slice(0, space);
  if (!/^\d+$/.test(head)) return { figure: null, unit: phrase };
  return { figure: head, unit: phrase.slice(space + 1) };
}

/**
 * Sorts by count, descending, then by code for a stable order.
 *
 * Deliberately not by amount: amounts in different currencies are not
 * comparable, so ordering by them would invent a ranking. Counts are plain
 * integers of transactions and mean the same thing in every row, so "the
 * currency most of the queue is in" is a question that has an answer.
 */
function byPendingWeight(a: PendingCurrencyTotal, b: PendingCurrencyTotal): number {
  if (b.count !== a.count) return b.count - a.count;
  return a.currency.localeCompare(b.currency);
}

interface TransactionStatsStripProps {
  stats: TransactionStats | undefined;
  isError: boolean;
  errorMessages: string[];
  onRetry: () => void;
  isFetching: boolean;
  /** True while these figures describe the previous filter, not the current one. */
  stale: boolean;
}

export function TransactionStatsStrip({
  stats,
  isError,
  errorMessages,
  onRetry,
  isFetching,
  stale,
}: TransactionStatsStripProps) {
  return (
    <section
      aria-labelledby="stats-heading"
      className={cx(STRIP_MIN_HEIGHT, 'border-line flex flex-col justify-center border-b py-6')}
    >
      {/* h3, matching the table's own sr-only heading: both are sections of
          the dashboard's h2, not siblings of it. */}
      <h3 id="stats-heading" className="sr-only">
        Summary of the filtered transactions
      </h3>

      {stats === undefined ? (
        isError ? (
          <Alert
            tone="error"
            title="Could not load the summary"
            messages={errorMessages}
            className="max-w-2xl"
          >
            <Button variant="secondary" size="sm" onClick={onRetry} loading={isFetching}>
              Try again
            </Button>
          </Alert>
        ) : (
          <StatsSkeleton />
        )
      ) : (
        <>
          {/* A failed refresh with figures already on screen keeps the figures
              and says so, the same way the table below does. Blanking a
              correct-as-of-a-moment-ago summary over a transient error would
              lose the reviewer more than it protects them from. */}
          {isError ? (
            <p className="text-pending-ink border-pending-line bg-pending-tint rounded-control mb-5 inline-flex max-w-max px-2.5 py-1.5 text-xs font-medium">
              Could not refresh the summary, showing the last loaded figures.
            </p>
          ) : null}
          <StatsBody stats={stats} stale={stale} />
        </>
      )}
    </section>
  );
}

function StatsBody({ stats, stale }: { stats: TransactionStats; stale: boolean }) {
  const { countsByStatus, pendingByCurrency, oldestPendingCreatedAt } = stats;
  const totals = [...pendingByCurrency].sort(byPendingWeight);

  // Phrased from the timestamp on every render, so the figure stays true in a
  // tab left open and no refetch is needed to keep it honest.
  const waiting = oldestPendingCreatedAt === null ? null : formatElapsed(oldestPendingCreatedAt);
  const elapsed = waiting === null ? null : splitElapsed(waiting);

  return (
    <div
      // Dimmed, not replaced, while the next filter is in flight: these numbers
      // were true one request ago, and the dim is what says so.
      className={cx(
        'grid gap-y-7 transition-opacity duration-150',
        BAND_GRID,
        stale && 'opacity-45',
      )}
    >
      <div className="min-w-0">
        <PendingLabel />
        {/*
         * The lead figure is set in ink, not in the pending amber. At 42px a
         * saturated figure reads as a warning banner rather than as a number,
         * and the hue is doing nothing here that the word above it is not
         * already doing. Colour stays where it carries meaning cheaply: the
         * marker on the label, the bar below, and the status marks in the
         * rows.
         */}
        <p className="display-figure text-ink mt-2 text-4xl">{countsByStatus.PENDING}</p>
        <StatusSplit counts={countsByStatus} />
      </div>

      <div className={cx('min-w-0', SLOT_VALUE, SLOT_DIVIDER)}>
        <BoardLabel />

        {totals.length === 0 ? (
          <p className={cx('text-ink-muted mt-3 text-sm', BOARD_RESERVE_CLASS)} style={BOARD_STYLE}>
            No pending value in this view.
          </p>
        ) : (
          /*
           * A <ul>, because it is an enumeration of five separate totals and
           * a screen reader should be told that rather than reading a run of
           * unattached numbers. The visual arrangement is a row; the semantics
           * are a list either way.
           */
          <ul className={cx(BOARD_CLASS, BOARD_RESERVE_CLASS)} style={BOARD_STYLE}>
            {totals.map((total) => (
              <CurrencyCell key={total.currency} total={total} />
            ))}
          </ul>
        )}
      </div>

      <div className={cx('min-w-0', SLOT_OLDEST, SLOT_DIVIDER)}>
        <h4 className="label-caps">Oldest waiting</h4>
        {oldestPendingCreatedAt === null || elapsed === null ? (
          <p className="text-ink-muted mt-3 text-sm">
            {oldestPendingCreatedAt === null
              ? 'Nothing is waiting in this view.'
              : // An unparseable timestamp gets the raw instant rather than a
                // confident wrong duration.
                formatDateTime(oldestPendingCreatedAt)}
          </p>
        ) : (
          <>
            <p className="mt-2">
              <time
                dateTime={oldestPendingCreatedAt}
                // The exact instant stays one hover away, because "6 months" is
                // the right granularity for triage and the wrong one for an audit.
                title={`Created ${formatDateTime(oldestPendingCreatedAt)}`}
                className="flex flex-wrap items-baseline gap-x-2"
              >
                {elapsed.figure === null ? (
                  <span className="text-pending-ink text-xl font-semibold tracking-tight">
                    {elapsed.unit}
                  </span>
                ) : (
                  <>
                    {/*
                     * This figure IS set in the pending amber, where the
                     * count on the left is not, and the difference is the
                     * point. 126 is a workload; six months is a number that
                     * should bother somebody. It is not colour alone: the
                     * label names it, the dot below repeats the hue and the
                     * duration is spelled out in words beside the figure.
                     */}
                    <span className="display-figure text-pending-ink text-4xl">
                      {elapsed.figure}
                    </span>
                    <span className="text-ink-muted text-base font-medium">{elapsed.unit}</span>
                  </>
                )}
              </time>
            </p>
            {/*
             * The date without the time, and not only for brevity. In the
             * narrowest slot this line has about 160px, and "since 07 Jun
             * 2026, 08:10" wrapped to a second line there, which grew the
             * band by 17px the moment the figures landed and moved the table
             * under the reader. The clock time also answers nothing this line
             * is for: the slot's whole point is that the oldest item has been
             * waiting six months, and the exact instant is already on the
             * figure's own title attribute and in the time element's
             * machine-readable value.
             */}
            <p className="text-ink-muted mt-2.5 flex items-center gap-2 text-xs whitespace-nowrap">
              <PendingDot />
              since <span className="tabular">{formatDate(oldestPendingCreatedAt)}</span>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The amber square that marks the pending zone, and the dot that repeats it
 * under the oldest wait. Both are decoration beside a word that already says
 * it, so both are hidden from assistive technology.
 */
function PendingTick() {
  return <span aria-hidden="true" className="bg-pending-ink size-1 shrink-0 rounded-[1px]" />;
}

function PendingDot() {
  return (
    <span
      aria-hidden="true"
      className="bg-pending-ink ring-pending-tint size-1.5 shrink-0 rounded-full ring-3"
    />
  );
}

/**
 * The band's three captions.
 *
 * They are components rather than markup inside the loaded branch because the
 * skeleton renders them too: a caption is known at first paint and there is
 * nothing to stand in for. Placeholdering it would be a grey bar that is not
 * the same width as the word it replaces, which is the exact mechanism by
 * which a loading state moves the page when it resolves.
 */
function PendingLabel() {
  return (
    <h4 className="label-caps flex items-center gap-2">
      <PendingTick />
      Pending review
    </h4>
  );
}

function BoardLabel() {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <h4 className="label-caps">Pending value by currency</h4>
      {/*
       * The rule, stated where the numbers are, not buried in a tooltip, and
       * in a bordered chip rather than as another run of grey text. Beside a
       * caps label at the same size, unboxed, it read as a second label; the
       * border is what makes it read as a note about the thing to its left.
       */}
      <p className="text-ink-soft rounded-control border-line text-2xs border px-1.5 py-0.5">
        one total per currency, never summed
      </p>
    </div>
  );
}

/**
 * The shape of the queue: one 3px rule divided by status, and a legend under
 * it naming the two figures the big number does not already give.
 *
 * ── WHY A BAR AND NOT THREE MORE NUMBERS ───────────────────────────────────
 * The question the left cell answers is "how much of the work is waiting",
 * and that is a proportion. Printed as counts it takes arithmetic; drawn as a
 * bar it takes a glance. The counts are still there in the legend, because a
 * bar is not a number and a reviewer reporting upwards needs the integer.
 *
 * Colour is never the only carrier: each legend entry pairs its swatch with
 * the count and the word, and the bar itself is a summary of what the legend
 * spells out rather than the only place the split is stated.
 *
 * The segments use the same three status inks as the badges in the table, so
 * amber means pending in both places. A bar is a graphic rather than text, so
 * the 1.4.3 text ratios do not govern it, but these are the measured 7:1 inks
 * anyway and at 3px a lighter tint would have disappeared.
 */
function StatusSplit({ counts }: { counts: TransactionStats['countsByStatus'] }) {
  const total = counts.PENDING + counts.APPROVED + counts.REJECTED;

  return (
    <>
      {/* The bar is aria-hidden: it is the legend's figures drawn, and a
          screen reader reading three unlabelled percentages would be noise.
          An empty set still paints the track, so the cell keeps its height. */}
      <div aria-hidden="true" className="bg-line mt-3 flex h-[3px] overflow-hidden rounded-full">
        {total === 0
          ? null
          : (['PENDING', 'APPROVED', 'REJECTED'] as const).map((status) => (
              <span
                key={status}
                className={SPLIT_SEGMENT_CLASS[status]}
                style={{ width: `${(counts[status] / total) * 100}%` }}
              />
            ))}
      </div>
      <p className={cx('text-ink-muted flex flex-wrap gap-x-3', LEGEND_LINE)}>
        {/* whitespace-nowrap per entry: left to itself the browser broke
            between "55" and "rejected", which put a figure on one line and
            the only thing identifying it on the next. */}
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className="bg-approved-ink size-1.5 shrink-0 rounded-[1px]" />
          {/* The count and its word are ONE flex item. Left as a span and a
              bare text node they were two, and the container's gap opened a
              6px hole inside "319 approved". */}
          <span>
            <span className="tabular font-medium">{counts.APPROVED}</span> approved
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden="true" className="bg-rejected-ink size-1.5 shrink-0 rounded-[1px]" />
          <span>
            <span className="tabular font-medium">{counts.REJECTED}</span> rejected
          </span>
        </span>
      </p>
    </>
  );
}

const SPLIT_SEGMENT_CLASS = {
  PENDING: 'bg-pending-ink block h-full',
  APPROVED: 'bg-approved-ink block h-full',
  REJECTED: 'bg-rejected-ink block h-full',
} as const;

/**
 * One currency on the board: its code and count on the top line, its total
 * underneath.
 *
 * ── WHY NOT <Money /> ──────────────────────────────────────────────────────
 * The board puts the code ABOVE the figure rather than beside it, because
 * five amounts in a row have to align on their own left edges to be scanned
 * down, and a trailing code of a different length would stop them doing that.
 * Money renders code-beside-figure by construction, which is right in a table
 * row and wrong here, so this cell does its own arrangement and shares the
 * formatter rather than the markup. The raw minor-unit string is still on the
 * element and in the title, exactly as Money does it, because in a
 * reconciliation dispute the integer is the value of record.
 */
/**
 * Mono for the code, as the table uses mono for the reference: the
 * fixed-width glyphs are what make a column of three-letter codes read as a
 * set of labels rather than as words.
 *
 * `text-2xs` rather than an arbitrary 0.6875rem, which is the same size but
 * carries no line height, so the code inherited the cell's 22px leading and
 * sat 3px below the count beside it. The token's own 1rem line is what puts
 * the two on one line.
 */
const CODE_CLASS = 'text-ink-muted text-2xs font-mono font-medium tracking-wider';

function CurrencyCell({ total }: { total: PendingCurrencyTotal }) {
  let formatted: string;
  try {
    formatted = formatAmount(total.amountMinor, total.currency);
  } catch {
    // formatAmount throws only when the string is not an integer, which means
    // the contract broke upstream. Show the raw value, flagged, rather than
    // rendering "NaN" or taking the whole band down over one cell.
    return (
      <li className={BOARD_CELL_CLASS} data-amount-minor={total.amountMinor}>
        <p className={CODE_CLASS}>{total.currency}</p>
        <p className="text-rejected-ink mt-1 truncate text-sm font-medium">
          <span className="sr-only">Invalid amount: </span>
          {total.amountMinor}
        </p>
      </li>
    );
  }

  return (
    <li
      className={BOARD_CELL_CLASS}
      data-amount-minor={total.amountMinor}
      title={`${formatted} ${total.currency} (${total.amountMinor} minor units), ${total.count} pending`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className={CODE_CLASS}>{total.currency}</span>
        {/* The count is the one thing a reviewer compares ACROSS currencies,
            because a count means the same thing in every one of them, so it
            sits at the far end of the cell where the eye can run down it.
            It shares the code's line box rather than sitting above or below
            the figure, so each cell is a caption line and a figure line and
            the five read as one board. */}
        <span className="text-ink-soft tabular text-2xs">{total.count}</span>
      </div>
      <p className="tabular text-ink mt-1 truncate text-lg font-semibold tracking-tight">
        {formatted}
      </p>
    </li>
  );
}

/**
 * The loading state is the band's own shape, not a spinner, for the same
 * reason the table has a skeleton rather than one: the first paint and the
 * loaded paint are the same box, so nothing moves.
 *
 * ── THE PLACEHOLDERS OCCUPY LINE BOXES, NOT BAR HEIGHTS ────────────────────
 * A 10px bar standing in for an 11px caps label is 6px short of the line box
 * that label will actually occupy, and a 32px bar standing in for a 42px
 * figure is 12px short. Those add up: at 1440 the band's own reserve absorbed
 * them, but on a phone, where the slots stack, the same skeleton moved the
 * table down 36px the moment the figures landed. Each placeholder is now a
 * bar centred inside a box the exact height of the text it stands in for, and
 * the margins between them are the ones the real markup uses.
 */
const SKELETON_FIGURE = 'mt-2 flex h-11 items-center';
const SKELETON_FOOTNOTE = 'mt-2.5 flex h-[1.0625rem] items-center';
/**
 * The legend's line box, reserved whether or not the text is there yet.
 *
 * It fits on one line in a wide slot and wraps to two in the narrowest one,
 * and which of those happens depends on the window rather than on the data.
 * Below xl both lines are reserved everywhere, which is what makes the
 * reserve a property of the component instead of a property of the reader's
 * screen width and keeps the table from stepping down 17px as the figures
 * land. At xl the slot is 200px, the two entries measure about 165, and
 * reserving a second line there would only pad the band.
 */
const LEGEND_LINE = 'mt-2.5 min-h-[2.125rem] text-xs xl:min-h-[1.0625rem]';
const BAR = 'bg-line block animate-pulse rounded-full';

function StatsSkeleton() {
  return (
    <div className={cx('grid gap-x-6 gap-y-7', BAND_GRID)} aria-hidden="true">
      <div className="min-w-0">
        <PendingLabel />
        <span className={SKELETON_FIGURE}>
          <span className={cx(BAR, 'h-8 w-20')} />
        </span>
        {/* The split's own track, undivided. It is already a 3px grey rule
            when there is nothing to divide, so it needs no placeholder. */}
        <div className="bg-line mt-3 h-[3px] rounded-full" />
        <span className={cx('flex items-start', LEGEND_LINE)}>
          <span className={cx(BAR, 'mt-[5px] h-2.5 w-40')} />
        </span>
      </div>

      <div className={cx('min-w-0', SLOT_VALUE, SLOT_DIVIDER)}>
        <BoardLabel />
        <div className={cx(BOARD_CLASS, BOARD_RESERVE_CLASS)} style={BOARD_STYLE}>
          {CURRENCIES.map((currency) => (
            <div key={currency} className={BOARD_CELL_CLASS}>
              <span className="flex h-4 items-center">
                <span className={cx(BAR, 'h-2.5 w-8')} />
              </span>
              <span className="mt-1 flex h-6 items-center">
                <span className={cx(BAR, 'h-3.5 w-24')} />
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className={cx('min-w-0', SLOT_OLDEST, SLOT_DIVIDER)}>
        <h4 className="label-caps">Oldest waiting</h4>
        <span className={SKELETON_FIGURE}>
          <span className={cx(BAR, 'h-8 w-28')} />
        </span>
        <span className={SKELETON_FOOTNOTE}>
          <span className={cx(BAR, 'h-2.5 w-36')} />
        </span>
      </div>
    </div>
  );
}
