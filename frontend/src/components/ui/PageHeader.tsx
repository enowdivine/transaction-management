import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

/**
 * The masthead every route starts with.
 *
 * ── WHY THIS IS A COMPONENT AND NOT THREE SIMILAR DIVS ─────────────────────
 * The three screens used to each roll their own heading: the dashboard set its
 * title at 21px beside a button, the create page set its at 17px inside a
 * card, and the detail page had no title at all, only a field labelled
 * "Reference". Three treatments of the same idea is exactly what made the app
 * read as a set of pages rather than as one product. The masthead is defined
 * once here, so the title size, the lead's measure, the space under it and the
 * rule that closes it are one decision applied three times.
 *
 * ── WHY IT SITS ON THE CANVAS ──────────────────────────────────────────────
 * No card, no fill, no shadow. The title of a page is not an object on the
 * page, and boxing it puts it on the same visual level as the data underneath,
 * which is the hierarchy inverted. A single hairline closes the block instead,
 * which is what gives the layout its editorial reading: masthead, rule, body.
 *
 * The heading element itself is the caller's, not this component's. The
 * dashboard's title is an h2 under the layout's h1, and the detail page's is a
 * focusable h2 that a completed decision hands focus back to. A component that
 * decided the level for them would have had to be told it anyway.
 */

/**
 * The page title's type. Exported so the caller can put it on whichever
 * heading element is semantically right, and so the two sizes below are the
 * only two sizes a page title is ever set at.
 */
export const PAGE_TITLE_CLASS = 'text-ink text-3xl font-semibold tracking-tight';

/**
 * The same role at the smaller display size, for a title that shares its line
 * with a figure that outranks it, as on the detail page where the amount is
 * the hero and the reference merely names the record.
 */
export const PAGE_TITLE_SMALL_CLASS = 'text-ink text-xl font-semibold tracking-tight';

interface PageHeaderProps {
  /** A breadcrumb or caps label, above the title. */
  eyebrow?: ReactNode;
  /** The heading element itself, so the caller keeps control of its level. */
  title: ReactNode;
  /** One sentence. Longer than that belongs on the page, not in its masthead. */
  lead?: string;
  /** The page's primary action, or the controls that act on the record. */
  actions?: ReactNode;
  /** Anything that belongs above the rule, such as the detail page's amount. */
  children?: ReactNode;
  className?: string;
}

export function PageHeader({
  eyebrow,
  title,
  lead,
  actions,
  children,
  className,
}: PageHeaderProps) {
  return (
    <header className={cx('border-line border-b pb-5', className)}>
      {eyebrow === undefined ? null : <div className="mb-4">{eyebrow}</div>}

      {/* items-start, not items-center: the action aligns with the first line
          of the title rather than drifting to the middle of a title that has
          a lead under it. */}
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
        <div className="min-w-0">
          {title}
          {lead === undefined ? null : (
            // max-w-2xl, because a line of prose running the full 1264px
            // measure is unreadable however well set it is.
            <p className="text-ink-muted mt-2 max-w-2xl text-base">{lead}</p>
          )}
        </div>
        {actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        )}
      </div>

      {children}
    </header>
  );
}
