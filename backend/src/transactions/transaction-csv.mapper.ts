import type { Transaction } from '@prisma/client';
import { csvNumeric, csvRow, csvText } from '../common/csv.js';
import { formatMinorUnits } from './domain/minor-units.js';
import type { TransactionFiltersQuery } from './dto/transaction-filters.query.js';

/**
 * A transaction row as a line of a reconciliation spreadsheet.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHO THIS FILE IS FOR, AND WHY THAT CHANGES THE ANSWERS
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * transaction.mapper.ts turns a row into JSON for a program. This turns a row
 * into a line a person opens in Excel next to a bank statement. The two want
 * different things from the same data, which is why this is a second mapper
 * and not a flag on the first:
 *
 *   The JSON mapper emits camelCase, because that is what a JavaScript client
 *   expects. This emits snake_case, because a spreadsheet column heading is
 *   read by a person and `amount_minor` is a phrase while `amountMinor` is an
 *   identifier.
 *
 *   The JSON mapper emits ONE amount, as a string, and the client formats it.
 *   This emits two, for the reason argued at the columns below.
 *
 *   The JSON mapper may emit anything a JSON parser accepts. This has to
 *   survive a spreadsheet, which is a far more hostile reader. See
 *   ../common/csv.ts.
 */

/**
 * The columns, in order, and the argument for each.
 *
 * ── id ────────────────────────────────────────────────────────────────────
 * The only immutable key. It is what a reviewer who spots a problem in the
 * sheet needs in order to call the API about that row, and it is the join key
 * if the file is loaded somewhere else. Wide and unreadable, which is why it
 * is first and then ignored: `reference` is the human handle, and it sits in
 * the next column.
 *
 * ── reference ─────────────────────────────────────────────────────────────
 * What support tickets, customer emails and the bank's own narration carry, so
 * it is the column a reconciliation is actually performed on. Worth noting
 * against the "long numeric value" failure: references are generated as
 * `TXN-` plus ten characters, so a spreadsheet never reads one as a number. A
 * purely numeric reference arriving from an import WOULD be at risk, and the
 * column is a free-text string in the schema, which is why it goes through
 * `csvText` like any other text rather than being trusted.
 *
 * ── status, currency ──────────────────────────────────────────────────────
 * Both from a closed set, both needed to make sense of any row in isolation.
 *
 * ── amount_minor AND amount: WHY BOTH ─────────────────────────────────────
 * One column cannot serve both readers.
 *
 * `amount_minor` is the exact integer the database holds, with no decimal
 * point and no separator. It is the authoritative column: a script, a pandas
 * frame or a re-import reads this one and gets the same value the API would
 * have returned, at any magnitude up to the BIGINT maximum.
 *
 * `amount` is the same money with the decimal point in the place the currency
 * puts it, for the person doing the reading. It is derived, and it is the one
 * to distrust if the two ever disagree.
 *
 * Naming matters here more than it looks. A single column called `amount`
 * holding 1500 is ambiguous between 1500 XAF and 15.00 USD, and the person who
 * guesses wrong has made a 100x error in a payments reconciliation. The suffix
 * `_minor` is the whole fix.
 *
 * ── THE SPREADSHEET-WILL-MANGLE-LARGE-NUMBERS PROBLEM, AND THE TRADE ─────
 * Excel parses a numeric cell into a double, so 9223372036854775807 in
 * `amount_minor` DISPLAYS as 9.22337E+18 and is damaged if the sheet is then
 * saved. There is no way to prevent that in a CSV without writing `="..."`,
 * which is a formula, and this export's one firm rule is that no cell in it is
 * a formula (../common/csv.ts explains why). So the trade is made explicitly:
 * `amount_minor` stays byte-exact in the FILE, which is what a machine reading
 * it back needs and what the tests assert, and the human reads `amount`, which
 * is well inside a double's exact range for any amount that exists. A reviewer
 * who needs Excel to show the full integer imports the column as Text. The
 * alternative, corrupting the authoritative column so that it looks right in
 * one program, is not a trade worth making in a money file.
 *
 * ── description ───────────────────────────────────────────────────────────
 * Free text from whoever created the transaction, so it is the formula
 * injection surface and the reason `csvText` exists. Empty when null.
 *
 * ── created_at, created_at_wat, updated_at: THE DATE DECISION ─────────────
 * `created_at` is ISO 8601 in UTC, which is unambiguous, sorts
 * lexicographically, and is the same string the JSON API returns, so a value
 * can be matched between the two without reformatting.
 *
 * `created_at_wat` is the second, human column, and it earns its place for one
 * specific reason: this file is read next to a Cameroonian bank statement, and
 * that statement is in West Africa Time. A transaction created at 00:30 WAT is
 * 23:30 the PREVIOUS DAY in UTC, so a reviewer matching on date alone against
 * a UTC-only column concludes the two systems disagree about which day the
 * money moved. That is a reconciliation failure caused purely by presentation,
 * and one extra column prevents it. Excel also reads `YYYY-MM-DD HH:MM:SS` as
 * a real datetime, which the ISO form with its `Z` it does not, so this is the
 * column that sorts and filters in the spreadsheet.
 *
 * The zone is in the column NAME, because an unlabelled local time is how two
 * people read one file and get different answers.
 *
 * `updated_at` is UTC only, with no second rendering. It is the nearest thing
 * the schema has to "when was this decided", so it belongs in the file, but it
 * is not what anyone matches a bank statement on, and a third date column
 * would cost more width than it returns. The precise decision timestamps are
 * in the status history, which the detail endpoint serves.
 */
export const TRANSACTION_CSV_COLUMNS = [
  'id',
  'reference',
  'status',
  'currency',
  'amount_minor',
  'amount',
  'description',
  'created_at',
  'created_at_wat',
  'updated_at',
] as const;

/** The header line, built from the column list so the two cannot drift. */
export const TRANSACTION_CSV_HEADER = csvRow(
  TRANSACTION_CSV_COLUMNS.map(csvText),
);

/**
 * West Africa Time, as a fixed offset from UTC.
 *
 * ── WHY A CONSTANT AND NOT A TIME ZONE LOOKUP ─────────────────────────────
 * Africa/Douala has been UTC+1 since 1912 and observes no daylight saving, so
 * the offset is a constant rather than a function of the date. Using
 * `toLocaleString` with a time zone instead would make the output depend on
 * the ICU data compiled into whichever Node build is running, and formatting
 * through a locale is where a date picks up a `12/5/2026` spelling that two
 * readers disagree about.
 *
 * What this would get wrong, written down because it is the thing a future
 * reader needs: if this service starts settling in a zone that is not UTC+1,
 * this column is no longer "local time", it is "Cameroon time", and the column
 * name is then the only honest thing about it. At that point the offset
 * belongs with the transaction, not in this file.
 */
const WAT_OFFSET_MINUTES = 60;

/**
 * One transaction as one CSV line.
 *
 * Takes the Prisma row rather than the response DTO on purpose. The DTO has
 * already turned the amount into a string and the dates into ISO text, and
 * this function needs the `bigint` and the `Date`: formatting the decimal
 * amount from a string would mean parsing it back, and the only lossless way
 * to parse it back is `BigInt`, which is what the row already holds.
 */
export function toTransactionCsvRow(row: Transaction): string {
  /* Null when the row's currency is not one this service knows an exponent
     for, which the create path makes impossible and an import does not. The
     cell is then left EMPTY rather than filled with a guess: an empty cell
     beside a populated `amount_minor` is visibly "not computed", whereas a
     wrong decimal point is invisible and off by a factor of 100. */
  const amount = formatMinorUnits(row.amountMinor, row.currency);

  return csvRow([
    csvText(row.id),
    csvText(row.reference),
    csvText(row.status),
    csvText(row.currency),
    /* The exact integer, unquoted and unadorned. This is the column a machine
       reads back, so nothing may be added to it. */
    csvNumeric(row.amountMinor.toString()),
    amount === null ? '' : csvNumeric(amount),
    csvText(row.description),
    csvNumeric(row.createdAt.toISOString()),
    csvNumeric(formatInWat(row.createdAt)),
    csvNumeric(row.updatedAt.toISOString()),
  ]);
}

/**
 * `YYYY-MM-DD HH:MM:SS` at UTC+1, independent of the server's time zone.
 *
 * Shifting the instant and then reading its UTC fields is deliberate: the
 * alternative, `getHours()` and friends, reads the fields in whatever zone the
 * Node process happens to run in, so the same row would export differently on
 * a developer's laptop and in a container set to UTC. This function has no
 * such dependency, which is also what makes it testable without setting TZ.
 */
function formatInWat(instant: Date): string {
  const shifted = new Date(instant.getTime() + WAT_OFFSET_MINUTES * 60_000);
  /* Seconds precision. The milliseconds are in the ISO column for anyone who
     needs them, and a bank statement does not carry them. */
  return shifted.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * The download's filename.
 *
 * ── WHY THE FILTER IS IN THE NAME ─────────────────────────────────────────
 * A reviewer ends a session with several of these in one Downloads folder, and
 * `transactions.csv`, `transactions(1).csv`, `transactions(2).csv` is the
 * state in which the wrong file gets attached to an email. The date and the
 * filter are what tell them apart, and they are also what makes the file
 * self-describing three weeks later when it turns up as an attachment with no
 * context: the export is a FILTERED set, and a filename that hides that
 * invites it to be read as the whole table.
 *
 * ── WHY THE SEARCH TERM IS SLUGGED AND NOT ESCAPED ────────────────────────
 * The term is user input and it is going into a response header. A carriage
 * return in it is header injection, a double quote ends the `filename="..."`
 * token early, and a non-ASCII byte is undefined behaviour in a header value
 * without RFC 5987 encoding. Escaping the characters known to be dangerous
 * means keeping that list correct forever; keeping only the characters known
 * to be safe does not. So the slug is an allow-list of `[a-z0-9]` runs joined
 * by hyphens, truncated, and that is the whole rule.
 */
export function transactionExportFilename(
  filters: TransactionFiltersQuery,
  exportedAt: Date,
): string {
  /* The date the file was produced, in UTC, so two exports a reviewer takes on
     the same day sort together whatever their machine's zone is. */
  const parts = ['transactions', exportedAt.toISOString().slice(0, 10)];

  /* `all` rather than nothing, so the unfiltered case says out loud that it is
     unfiltered instead of leaving a gap the reader has to interpret. */
  parts.push(filters.status ? filters.status.toLowerCase() : 'all');

  if (filters.search) {
    const slug = filenameSlug(filters.search);
    /* A term made entirely of characters the slug drops still has to leave a
       mark, or an export of `??` and an export of everything would download
       under the same name. */
    parts.push(slug.length > 0 ? `search-${slug}` : 'search');
  }

  return `${parts.join('-')}.csv`;
}

/** Keep what is known to be safe in a header and a filename, nothing else. */
function filenameSlug(term: string): string {
  return (
    term
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-|-$/g, '')
      /* Bounded, because `search` accepts 100 characters and a filename made
       mostly of a search term is as hard to read as one with no term at all. */
      .slice(0, 24)
      .replaceAll(/-$/g, '')
  );
}
