/**
 * The product mark.
 *
 * ── WHY A SOLID SHAPE AND NOT A LINE DRAWING ──────────────────────────────
 * This was three 2px strokes (an inbound arrow, an outbound arrow and a
 * settlement rule) rendered at 18px. Three strokes inside an 18px box leaves
 * about four pixels between them, which on a non-retina screen is one grey
 * smudge: the idea was legible in the editor at 200px and nowhere else. A mark
 * has to be designed at the size it is used at, and at 16 to 24px the only
 * thing that survives is mass.
 *
 * So: one filled rounded square carrying one glyph, knocked out of it. One
 * idea, not three, and the idea kept is movement, because a transaction is
 * value going somewhere. Approval and settlement are states this product
 * reports; movement is the thing it is about.
 *
 * ── WHY THE GLYPH IS A HOLE AND NOT A SECOND FILL ─────────────────────────
 * The whole mark is a single path filled with `currentColor`, with the arrow
 * cut out of it by the even-odd rule. That is what makes it work in one
 * colour: there is only one colour in it. It inherits the accent in the
 * header, goes solid black in a print stylesheet and keeps its glyph in both,
 * because the glyph is whatever is behind the mark rather than a white shape
 * that would disappear on a white page.
 *
 * Inline SVG rather than a file: it is one path, it follows `currentColor`
 * without a second asset, and it cannot arrive late and shift the header
 * while it loads.
 *
 * `aria-hidden` on the glyph: the accessible name belongs to the link that
 * wraps it, not to the drawing.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path
        // The rounded square, then the arrow, in one path. `evenodd` makes the
        // second subpath a hole rather than an overlap.
        //
        // The arrow's shaft is deliberately long and its head deliberately
        // blunt: a slender arrow is the first thing to vanish at favicon size,
        // and the counter has to stay wide enough to read as a shape rather
        // than as a nick in the corner of a square.
        fillRule="evenodd"
        clipRule="evenodd"
        d="M6.4 2H17.6A4.4 4.4 0 0 1 22 6.4V17.6A4.4 4.4 0 0 1 17.6 22H6.4A4.4 4.4 0 0 1 2 17.6V6.4A4.4 4.4 0 0 1 6.4 2ZM12 6.6V10.3H6.2V13.7H12V17.4L18.2 12Z"
      />
    </svg>
  );
}
