import { describe, expect, it } from 'vitest';
import { formatElapsed } from './duration';

const NOW_ISO = '2026-12-04T12:00:00.000Z';
const NOW = Date.parse(NOW_ISO);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function ago(ms: number): string {
  return new Date(NOW - ms).toISOString();
}

describe('formatElapsed', () => {
  it('phrases anything under a minute without a number', () => {
    expect(formatElapsed(ago(0), NOW)).toBe('under a minute');
    expect(formatElapsed(ago(59_999), NOW)).toBe('under a minute');
  });

  it('phrases a future timestamp as under a minute rather than as a negative age', () => {
    // A timestamp ahead of the browser clock means skew, not data. "in 3
    // minutes" for a transaction that already exists would be stranger than
    // rounding the skew away.
    expect(formatElapsed(ago(-3 * MINUTE), NOW)).toBe('under a minute');
  });

  it('uses the singular at exactly one of a unit', () => {
    expect(formatElapsed(ago(MINUTE), NOW)).toBe('1 minute');
    expect(formatElapsed(ago(HOUR), NOW)).toBe('1 hour');
    expect(formatElapsed(ago(DAY), NOW)).toBe('1 day');
  });

  it('reports only the largest unit, because a triage queue does not need the remainder', () => {
    // "5 days" and not "5 days, 3 hours and 12 minutes": the reviewer is
    // deciding what to look at next, not reconciling.
    expect(formatElapsed(ago(5 * DAY + 3 * HOUR + 12 * MINUTE), NOW)).toBe('5 days');
    expect(formatElapsed(ago(90 * MINUTE), NOW)).toBe('1 hour');
  });

  it('rolls up into months and years at the nominal bucket sizes', () => {
    expect(formatElapsed(ago(29 * DAY), NOW)).toBe('29 days');
    expect(formatElapsed(ago(30 * DAY), NOW)).toBe('1 month');
    expect(formatElapsed(ago(364 * DAY), NOW)).toBe('12 months');
    expect(formatElapsed(ago(365 * DAY), NOW)).toBe('1 year');
  });

  it('returns null on an unparseable timestamp so the caller can omit the line', () => {
    // Rather than printing "NaN days" next to a real amount.
    expect(formatElapsed('not a date', NOW)).toBeNull();
    expect(formatElapsed('', NOW)).toBeNull();
  });
});
