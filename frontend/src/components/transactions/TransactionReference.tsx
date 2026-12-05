/**
 * A transaction reference, with its prefix set quieter than the part that
 * identifies the record.
 *
 * Every reference in the system begins "TXN-". In a column of twenty that
 * prefix is eighty characters of ink saying the same thing twenty times, and
 * it is the first thing the eye hits on every row, so it slows down the one
 * scan this screen exists for. Dropping it is not an option: it is part of
 * the value a reviewer pastes into a ticket, and a reference shown without it
 * is the wrong string.
 *
 * So it stays in the text, selectable and copyable, and is simply set at
 * `ink-soft` while the distinguishing tail keeps `ink`. The eye lands on the
 * part that differs.
 *
 * The split is on the first hyphen and is defensive: a reference that does
 * not contain one, which the contract does not forbid, is rendered whole at
 * full strength rather than guessed at.
 */
export function TransactionReference({ reference }: { reference: string }) {
  const split = reference.indexOf('-');
  if (split === -1) return <>{reference}</>;

  return (
    <>
      {/*
       * `text-current/60` rather than a token, deliberately. This span sits
       * inside a link that changes colour on hover and on focus, and a fixed
       * grey would stay grey while the rest of the reference turned accent,
       * breaking the string into two differently coloured halves. Relative to
       * whatever the link currently is, the prefix is always one step behind
       * it.
       */}
      <span className="text-current/60">{reference.slice(0, split + 1)}</span>
      {reference.slice(split + 1)}
    </>
  );
}
