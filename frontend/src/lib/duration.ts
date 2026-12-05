/**
 * How long ago something happened, phrased from the timestamp at render time.
 *
 * Why phrase it here rather than take a number from the server: the server
 * would have to send "6 days", and that string starts rotting the moment it is
 * cached. The timestamp does not. Deriving the phrase on every render means a
 * tab left open overnight shows a day more without a refetch, and the same
 * answer is available on a row the strip has never seen.
 *
 * The scale is deliberately coarse. A reviewer triaging a queue needs to know
 * whether the oldest pending item has waited an hour or half a year; "5 days,
 * 3 hours and 12 minutes" is noise at that decision point.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/* Nominal month and year. These are display buckets, not calendar arithmetic:
   nothing is computed from them, so the drift of a 30 day month is invisible at
   this granularity and avoids a date library for one label. */
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

interface DurationUnit {
  ms: number;
  singular: string;
  plural: string;
}

const UNITS: readonly DurationUnit[] = [
  { ms: YEAR_MS, singular: 'year', plural: 'years' },
  { ms: MONTH_MS, singular: 'month', plural: 'months' },
  { ms: DAY_MS, singular: 'day', plural: 'days' },
  { ms: HOUR_MS, singular: 'hour', plural: 'hours' },
  { ms: MINUTE_MS, singular: 'minute', plural: 'minutes' },
];

const UNDER_A_MINUTE = 'under a minute';

/**
 * Formats the gap between an ISO timestamp and now as a bare quantity, with no
 * "ago": the call site supplies the verb, so the same function serves "waiting
 * 6 days" and "decided 2 hours ago".
 *
 * Returns null on an unparseable timestamp rather than a cheerful wrong answer,
 * so the caller can leave the line out instead of printing "NaN days".
 *
 * A timestamp in the future, which means clock skew between the server and this
 * browser rather than real data, falls into the same bucket as a few seconds
 * ago. Reporting "in 3 minutes" for a transaction that already exists would be
 * stranger than rounding it to nothing.
 */
export function formatElapsed(iso: string, now: number = Date.now()): string | null {
  const started = new Date(iso).getTime();
  if (Number.isNaN(started)) return null;

  const elapsed = now - started;
  if (elapsed < MINUTE_MS) return UNDER_A_MINUTE;

  for (const unit of UNITS) {
    const value = Math.floor(elapsed / unit.ms);
    if (value >= 1) return `${value} ${value === 1 ? unit.singular : unit.plural}`;
  }

  return UNDER_A_MINUTE;
}
