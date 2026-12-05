import type { Currency } from '../../api/types';
import { cx } from '../../lib/cx';
import { formatAmount } from '../../lib/money';

/**
 * Three sizes, one treatment.
 *
 * `table` is the figure in a row and is set one step above the row's own 13px
 * and one weight heavier, because the money column is the hero of a row: a
 * reviewer scanning the queue is scanning amounts, and everything else in the
 * row is there to qualify the amount they stopped on.
 *
 * `summary` is the per-currency total in the dashboard's summary band, where
 * the figure shares its line with a count and cannot be set at display size
 * without the longest supported amount running into it.
 *
 * `hero` is the detail page's amount, which is the single most important thing
 * on that screen and is set at the display scale to say so.
 */
type MoneyVariant = 'table' | 'summary' | 'hero';

const AMOUNT_CLASSES: Record<MoneyVariant, string> = {
  table: 'tabular text-ink text-base font-semibold',
  summary: 'display-figure text-ink text-lg',
  hero: 'display-figure text-ink text-4xl',
};

/**
 * The currency code never grows with the figure. It is confirmation, not
 * information: at hero size a 42px "XAF" beside a 42px amount would read as
 * part of the number rather than as a label on it.
 *
 * In the table it gets a fixed 2rem slot and is set in mono, left aligned
 * inside it. That is what makes the amounts in a column line up: the figures
 * are right aligned against the code's left edge rather than against the
 * cell, so a four-digit USD amount and a nine-digit XAF one still end on the
 * same vertical line instead of being pushed around by a code that happens
 * to render a pixel wider. It is the same reason the figures are tabular.
 */
const CODE_CLASSES: Record<MoneyVariant, string> = {
  table: 'text-ink-soft text-2xs w-8 shrink-0 text-left font-mono font-medium tracking-wider',
  summary: 'text-ink-soft text-xs font-semibold',
  hero: 'text-ink-soft text-sm font-semibold tracking-wide',
};

interface MoneyProps {
  /** The untouched string from the API. */
  amountMinor: string;
  currency: Currency;
  variant?: MoneyVariant;
  className?: string;
}

/**
 * Renders a minor-unit string as money.
 *
 * The amount dominates and the currency code sits behind it at a smaller size
 * and lower contrast. In a transaction table the figure is what the eye scans
 * and the code is confirmation, so giving them equal weight would slow the scan
 * down for no information gained.
 *
 * The raw minor-unit integer is kept in a data attribute and the title, so the
 * exact value the API sent is always one hover or one DOM inspection away. In a
 * reconciliation dispute the formatted figure is the derived value and that
 * integer is the value of record.
 */
export function Money({ amountMinor, currency, variant = 'table', className }: MoneyProps) {
  let formatted: string;
  try {
    formatted = formatAmount(amountMinor, currency);
  } catch {
    // formatAmount throws only when the string is not an integer, which means
    // the contract broke upstream. Show the raw value, flagged, rather than
    // rendering "NaN" or taking the whole table down over one bad row.
    return (
      <span
        className={cx('text-rejected-ink text-sm font-medium', className)}
        data-amount-minor={amountMinor}
        title="This amount is not a valid integer in minor units"
      >
        <span className="sr-only">Invalid amount: </span>
        {amountMinor} {currency}
      </span>
    );
  }

  return (
    <span
      className={cx('inline-flex items-baseline gap-1.5', className)}
      data-amount-minor={amountMinor}
      title={`${formatted} ${currency} (${amountMinor} minor units)`}
    >
      <span className={AMOUNT_CLASSES[variant]}>{formatted}</span>
      <span className={CODE_CLASSES[variant]}>{currency}</span>
    </span>
  );
}
