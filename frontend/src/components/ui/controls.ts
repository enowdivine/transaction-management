/**
 * Shared control classes.
 *
 * Constants rather than wrapper components, so native attributes (inputMode,
 * rows, autoComplete, aria-*) stay directly available at the call site. The
 * heights match Button's `md` size, 40px, so a filter row lines up on one
 * baseline and every control in it clears a touch target.
 */

/**
 * ── FOCUS ──────────────────────────────────────────────────────────────────
 * One focus treatment for every filled control in the app: the border turns
 * accent and a soft accent halo sits immediately outside it.
 *
 * It replaces the global `:focus-visible` outline on these controls rather than
 * adding to it, which is what `outline-hidden` is doing. Why replace it: the
 * global ring is drawn at a 2px offset, which is right for a link or an icon
 * button sitting in text, and wrong for a bordered box, where a detached ring
 * floating around the field reads as a browser default rather than a decision.
 * The halo hugs the border instead, so the whole field lights up as one object.
 * Links, buttons and the table's controls keep the global ring: the two
 * treatments split cleanly along "is this a field you type into".
 *
 * `outline-hidden`, not `outline-none`: Tailwind's version keeps a transparent
 * outline in place, which Windows high contrast mode repaints as a real one.
 * With `outline-none` the halo is a box-shadow that forced-colors discards, and
 * focus would be invisible for the users who most need it.
 *
 * Both halves move together, so there is no state where the border has changed
 * and the ring has not.
 */
const FOCUS = [
  'focus-visible:border-accent',
  'focus-visible:ring-accent/35',
  'focus-visible:ring-[3px]',
  'focus-visible:outline-hidden',
].join(' ');

/**
 * The invalid treatment, also shared. It is a border, a tint and a ring, so an
 * error state is visible without reading the message and does not rest on a
 * single hairline of red. The message itself is tied to the control by
 * aria-describedby at the call site; see fieldIds.ts.
 */
const INVALID = [
  'aria-invalid:border-rejected-line',
  'aria-invalid:bg-rejected-tint/40',
  'aria-invalid:ring-rejected-line',
  'aria-invalid:ring-1',
  // The field is in error whether or not it is focused, so the invalid ring
  // yields to the focus halo rather than sitting under it at a different size.
  'aria-invalid:focus-visible:ring-[3px]',
  'aria-invalid:focus-visible:ring-rejected-line',
  'aria-invalid:focus-visible:border-rejected-ink',
].join(' ');

const CONTROL_BASE = [
  'rounded-control border-line-strong bg-surface text-ink placeholder:text-ink-soft border text-sm',
  'transition-[color,background-color,border-color,box-shadow] duration-100',
  FOCUS,
].join(' ');

export const INPUT_CLASS = `${CONTROL_BASE} ${INVALID} h-10 w-full px-3`;

/**
 * The same shell with no horizontal padding, for a field that carries icons or
 * controls inside its box and therefore sets its own asymmetric padding. It is
 * a separate export rather than an override at the call site because relying on
 * `pl-8` to beat `px-2.5` relies on Tailwind's output order, which is not
 * something a component should be betting on.
 */
export const INPUT_SHELL_CLASS = `${CONTROL_BASE} ${INVALID} h-10 w-full`;

/** Textareas opt out of the fixed height. */
export const TEXTAREA_CLASS = `${CONTROL_BASE} ${INVALID} w-full px-3 py-2.5`;

/**
 * The custom Select's trigger. It reuses CONTROL_BASE so the dropdown sits on
 * the same shell as the text inputs beside it: the control is hand-rolled, but
 * it is not a different design.
 */
export const SELECT_TRIGGER_CLASS = `${CONTROL_BASE} ${INVALID} flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:text-ink-soft disabled:bg-surface-muted`;

/**
 * A small control sitting inside a field's own box, such as the search box's
 * clear button. It keeps the global focus ring at a tighter offset, because at
 * this size the standard 2px offset would collide with the field's border.
 */
export const INLINE_CONTROL_CLASS = [
  'rounded-control text-ink-soft hover:text-ink hover:bg-surface-hover',
  'focus-visible:outline-accent inline-flex size-7 items-center justify-center',
  'transition-colors focus-visible:outline-2 focus-visible:outline-offset-0',
].join(' ');
