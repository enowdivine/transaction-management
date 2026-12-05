/**
 * Dates come from the API as ISO strings. They are formatted for display only,
 * and the raw string stays on the element's `dateTime` attribute so the exact
 * value remains available to a reader, a scraper or a copy and paste.
 *
 * en-GB with a short month is used deliberately: "04 Dec 2026" cannot be
 * misread, whereas 04/12/2026 and 12/04/2026 are the same string to a British
 * reader and an American one. In a payments back office that ambiguity is not
 * acceptable.
 */

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
};

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

const dateFormatter = new Intl.DateTimeFormat('en-GB', DATE_OPTIONS);
const timeFormatter = new Intl.DateTimeFormat('en-GB', TIME_OPTIONS);
const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', { ...DATE_OPTIONS, ...TIME_OPTIONS });

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Falls back to the raw string, which is the truth, rather than "Invalid Date". */
export function formatDate(iso: string): string {
  const date = parse(iso);
  return date === null ? iso : dateFormatter.format(date);
}

export function formatTime(iso: string): string {
  const date = parse(iso);
  return date === null ? '' : timeFormatter.format(date);
}

export function formatDateTime(iso: string): string {
  const date = parse(iso);
  return date === null ? iso : dateTimeFormatter.format(date);
}
