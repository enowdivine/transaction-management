import { LIST_TABLE_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { cx } from '../../lib/cx';
import { TransactionsTableHead } from './TransactionsTable';
import { BODY_CELL_CLASS, TABLE_CLASS, TRANSACTION_COLUMNS } from './tableLayout';

/**
 * The loading state is the list, minus the data: same header, same column
 * widths, same row height, so the layout does not move when the response
 * lands. It follows the list through the same breakpoint, because a table
 * skeleton that resolves into a stack of cards would move everything on the
 * page at the moment the data arrives, which is exactly what a skeleton
 * exists to prevent.
 *
 * aria-hidden on the body: the list's live region already announces "Loading
 * transactions" once, and a screen reader does not need eight rows of nothing.
 */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  const asTable = useMediaQuery(LIST_TABLE_QUERY);

  if (!asTable) {
    return (
      <div aria-hidden="true">
        {Array.from({ length: Math.min(rows, 4) }, (_, index) => (
          <div key={index} className="border-line flex flex-col gap-3 border-b p-4 last:border-b-0">
            <div className="flex items-center justify-between gap-3">
              <span className="bg-line block h-3 w-28 animate-pulse rounded-full" />
              <span className="bg-line block h-4 w-20 animate-pulse rounded-full" />
            </div>
            {/* Taller than the rest: it stands in for the card's display-size
                amount, which is the one element whose height would otherwise
                change when the data lands. */}
            <span className="bg-line block h-5 w-36 animate-pulse rounded-full" />
            <span className="bg-line block h-3 w-3/4 animate-pulse rounded-full" />
            <span className="bg-line block h-2.5 w-44 animate-pulse rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="overflow-hidden">
      <table className={TABLE_CLASS}>
        <caption className="sr-only">Loading transactions</caption>
        <TransactionsTableHead />
        <tbody aria-hidden="true">
          {Array.from({ length: rows }, (_, rowIndex) => (
            <tr key={rowIndex}>
              {TRANSACTION_COLUMNS.map((column) => (
                <td key={column.key} className={cx(BODY_CELL_CLASS, column.widthClass)}>
                  <span
                    className={cx(
                      'bg-line block h-3 animate-pulse rounded-full',
                      column.skeletonClass,
                      column.align === 'right' && 'ml-auto',
                    )}
                    // Staggered so the row reads as one object loading rather
                    // than every cell pulsing in lockstep.
                    style={{ animationDelay: `${rowIndex * 70}ms` }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
