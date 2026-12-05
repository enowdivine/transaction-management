/**
 * The container treatments used in the app, defined once.
 *
 * ── WHY NONE OF THEM CASTS A SHADOW ────────────────────────────────────────
 * This interface is a console: it gets its structure from thin rules and
 * tight grouping, not from panels floating off the page. On a near-white
 * canvas a shadowed card is barely a card anyway, and a screen full of them
 * reads as a set of equal grey rectangles with nothing to rank them. So the
 * data surfaces are white blocks bounded by a visible hairline, and the only
 * shadow left in the system belongs to the modal and the popovers, which are
 * the two things that really are above the page.
 *
 * SHEET is for a full-measure data surface that runs the width of the page,
 * such as the dashboard's toolbar and table. It has no side borders and no
 * radius: the white simply starts and stops at two rules, which is what makes
 * the list read as a continuous sheet of records rather than as a widget.
 *
 * PANEL is for a bounded record that sits beside other things, such as the
 * detail page's two columns or the create form.
 *
 * SUBPANEL is for a nested block inside either, which gets a tinted fill
 * rather than a second border competing with its parent's.
 */
export const SHEET_CLASS = 'border-line bg-surface border-y';

export const PANEL_CLASS = 'border-line bg-surface rounded-panel border';

/**
 * The strip a PANEL is titled by.
 *
 * It is the table's own column-heading band: the same caps label, the same
 * tinted fill, the same rule under it, the same 1rem gutter. The panels on
 * the detail page and the create page used to title themselves with a 17px
 * semibold sentence sitting inside the padding, which is a document heading
 * rather than a console one, and it was the single thing that made those two
 * screens read as a different product from the dashboard. A record and a
 * table of records should be labelled the same way.
 *
 * The caller puts the heading element inside it, as with PageHeader, because
 * the right level depends on the page.
 */
export const PANEL_HEAD_CLASS =
  'border-line bg-surface-muted rounded-t-panel flex items-center justify-between gap-3 border-b px-4 py-2.5';

/**
 * The page's measure, defined once so the header rule and the content beneath
 * it line up to the pixel on every route.
 *
 * 84rem, not the 72rem this used to be. A transaction table is a wide object:
 * at 72rem the description column truncated at about forty characters and a
 * 1440px screen showed 150px of empty canvas down each side, which is the
 * single thing that made the app read as a demo rather than as a tool. 84rem
 * less the 2.5rem gutters gives a 1264px measure, which still leaves a visible
 * margin at 1440 rather than running to the edge.
 */
export const PAGE_SHELL_CLASS = 'mx-auto w-full max-w-[84rem] px-5 sm:px-10';

export const SUBPANEL_CLASS = 'border-line bg-surface-muted rounded-control border';

/**
 * The floating listbox of the custom Select, and the row preview. Both take
 * the shadow, because both genuinely float above the rows underneath them and
 * a popover over a table of numbers has to say unambiguously that it is not
 * part of the table.
 */
export const POPOVER_CLASS = 'border-line-strong bg-surface rounded-control border shadow-panel';
