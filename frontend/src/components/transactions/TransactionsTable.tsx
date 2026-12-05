import type { Transaction } from '../../api/types';
import { LIST_TABLE_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { cx } from '../../lib/cx';
import { TransactionCard } from './TransactionCard';
import { TransactionRow } from './TransactionRow';
import { HEAD_CELL_CLASS, TABLE_CLASS, TRANSACTION_COLUMNS } from './tableLayout';

/**
 * The list of transactions, in whichever of its two shapes the window has room
 * for: a dense table from 80rem up, cards below it. See useMediaQuery for why
 * the switch is in JavaScript and LIST_TABLE_QUERY for where 80rem comes from.
 *
 * ── ONE SCROLLBAR, AND THE HEADINGS FOLLOW THE PAGE ────────────────────────
 * This used to be a fixed-height window with its own scrollbar, so the page
 * had two: one moving the rows and one moving everything else, with the
 * boundary between them invisible and the wheel landing on whichever the
 * pointer happened to be over. It also capped the list at whatever height the
 * window had left, which on a 1440x900 screen was about nine rows out of a
 * queue of 126.
 *
 * The list is now in the page's own flow and the page is the only thing that
 * scrolls. The column headings are sticky against the viewport rather than
 * against a container, offset by the height of the app header so they come to
 * rest directly under it. The cost is that the filter toolbar scrolls away,
 * which is the right thing to lose: it is set once and read never, where the
 * column headings are read on every row. The gain is that past the masthead
 * the whole window is rows.
 *
 * Neither shape knows anything about fetching: both take rows and render rows,
 * and neither knows about pagination or filters. Each item owns its own
 * decision, through useRowDecision, so one reviewer's in-flight approval
 * cannot disable the list underneath them.
 *
 * Density in the table is deliberate. Rows are 36px, not the 56px a default
 * card-style table would give, because the job here is scanning a few hundred
 * transactions for the ones that need a decision. The header sticks so the
 * column meaning survives that scroll.
 */
export function TransactionsTableHead() {
  return (
    <thead>
      <tr>
        {TRANSACTION_COLUMNS.map((column) => (
          <th
            key={column.key}
            // scope="col" so a screen reader can announce the column while
            // reading a cell, which a bare <th> does not guarantee.
            scope="col"
            className={cx(
              HEAD_CELL_CLASS,
              column.widthClass,
              column.align === 'right' ? 'text-right' : 'text-left',
            )}
          >
            {column.label === '' ? (
              <span className="sr-only">{column.srLabel ?? ''}</span>
            ) : (
              column.label
            )}
          </th>
        ))}
      </tr>
    </thead>
  );
}

interface TransactionsTableProps {
  transactions: Transaction[];
  /** Dims the items while the next page or filter is in flight. */
  stale?: boolean;
}

export function TransactionsTable({ transactions, stale = false }: TransactionsTableProps) {
  const asTable = useMediaQuery(LIST_TABLE_QUERY);

  return (
    <div
      /*
       * Named for the row preview, which measures against it to decide
       * whether to open downwards or upwards. See RowPreview: it takes the
       * smaller of this element's bottom and the viewport's, so the panel is
       * never cut off whether the list is clipped by a container or simply
       * runs past the fold.
       */
      data-row-preview-boundary=""
      /*
       * `relative` is load bearing, not decoration. Every row carries sr-only
       * live regions (the copy confirmation, the decision outcome), and
       * Tailwind's sr-only is `position: absolute`. With no positioned
       * ancestor those resolved against the initial containing block, which
       * put them at the end of the document and gave the page 217px of
       * scroll made entirely of invisible 1px spans.
       *
       * There is deliberately NO overflow here. See the note on the page's
       * single scrollbar below.
       */
      className="relative"
    >
      {asTable ? (
        <table className={TABLE_CLASS}>
          <caption className="sr-only">
            Transactions, with reference, amount, status, description, creation date and the approve
            and reject controls for the ones still pending
          </caption>
          <TransactionsTableHead />
          <tbody className={cx('transition-opacity duration-150', stale && 'opacity-45')}>
            {transactions.map((transaction) => (
              <TransactionRow key={transaction.id} transaction={transaction} />
            ))}
          </tbody>
        </table>
      ) : (
        // A list, not a stack of divs: it is still an enumeration of items and
        // a screen reader should still be told how many there are.
        <ul
          aria-label="Transactions"
          className={cx('transition-opacity duration-150', stale && 'opacity-45')}
        >
          {transactions.map((transaction) => (
            <TransactionCard key={transaction.id} transaction={transaction} />
          ))}
        </ul>
      )}
    </div>
  );
}
