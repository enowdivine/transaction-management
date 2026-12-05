import { CURRENCY_DECIMALS, type Currency } from '../api/types';

/**
 * Money formatting for minor-unit amounts that arrive as strings.
 *
 * The whole file exists to avoid one line of code: `Number(amountMinor)`.
 * A JSON number above 2^53 - 1 is silently rounded, so the string from the API
 * is the only trustworthy representation. Everything below works on the digits
 * directly, and the grouped integer part goes through Intl with a **BigInt**,
 * which Intl.NumberFormat formats exactly, with no float step in between.
 */

const MINOR_UNITS_PATTERN = /^-?\d+$/;

export function isValidMinorUnits(value: string): boolean {
  return MINOR_UNITS_PATTERN.test(value);
}

export function getCurrencyDecimals(currency: Currency): number {
  return CURRENCY_DECIMALS[currency];
}

interface SplitAmount {
  negative: boolean;
  /** Digits before the decimal separator, ungrouped, no sign. */
  whole: string;
  /** Digits after it, already padded to the currency's exponent. '' when zero. */
  fraction: string;
}

/**
 * Splits a minor-unit digit string into major/minor parts by moving the decimal
 * point `decimals` places left. Pure string work: no division, no rounding.
 */
function splitMinorUnits(amountMinor: string, decimals: number): SplitAmount {
  const negative = amountMinor.startsWith('-');
  const digits = negative ? amountMinor.slice(1) : amountMinor;

  if (decimals === 0) {
    return { negative, whole: digits, fraction: '' };
  }

  const padded = digits.padStart(decimals + 1, '0');
  return {
    negative,
    whole: padded.slice(0, padded.length - decimals),
    fraction: padded.slice(padded.length - decimals),
  };
}

const groupingFormatter = new Intl.NumberFormat('en-US', { useGrouping: true });

/**
 * Formats the number part only: ('150000', 'XAF') gives '150,000' and
 * ('150000', 'USD') gives '1,500.00'. The currency code is rendered separately,
 * at a different size, by the Money component.
 *
 * Throws on a non-integer string rather than rendering 'NaN': a malformed
 * amount means the contract broke upstream, and that should be visible.
 */
export function formatAmount(amountMinor: string, currency: Currency): string {
  if (!isValidMinorUnits(amountMinor)) {
    throw new TypeError(`Expected an integer string in minor units, received "${amountMinor}"`);
  }

  const decimals = getCurrencyDecimals(currency);
  const { negative, whole, fraction } = splitMinorUnits(amountMinor, decimals);

  // BigInt keeps arbitrarily large amounts exact through grouping.
  const groupedWhole = groupingFormatter.format(BigInt(whole));
  const body = fraction === '' ? groupedWhole : `${groupedWhole}.${fraction}`;

  return negative ? `-${body}` : body;
}

/**
 * Converts what a user types in major units ('1500.25') into minor units
 * ('150025') without touching floats: 1500.25 * 100 is 150024.99999999999 in
 * IEEE 754, and that is exactly the class of bug this app is about.
 *
 * Returns null when the input is not a well-formed amount for the currency, so
 * the caller decides the message.
 */
export function parseMajorToMinor(input: string, currency: Currency): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;

  const decimals = getCurrencyDecimals(currency);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;

  const [, whole = '', fractionInput = ''] = match;
  // More decimals than the currency has would have to be rounded, and silently
  // rounding someone's money is never the right call: reject it instead.
  if (fractionInput.length > decimals) return null;

  const fraction = fractionInput.padEnd(decimals, '0');
  const minor = `${whole}${fraction}`.replace(/^0+(?=\d)/, '');
  return minor;
}

/** Example placeholder for the amount field, correct per currency. */
export function amountPlaceholder(currency: Currency): string {
  return getCurrencyDecimals(currency) === 0 ? '150000' : '1500.00';
}

/**
 * The accepted shape of the amount field, per currency, as an HTML `pattern`.
 *
 * ── WHY PATTERN AND NOT STEP ───────────────────────────────────────────────
 * `step` is the attribute that would normally express "this field moves in
 * whole units" versus "this field moves in hundredths", and it only has meaning
 * on `type="number"`. The amount field is deliberately `type="text"`, because a
 * number input lets the browser localise and coerce the value and quietly
 * accepts exponent notation such as `1e5`, and this is a payments form where
 * the string the user typed is the thing being converted to minor units.
 *
 * So the granularity is declared the way a text input can declare it: a pattern
 * that permits a decimal part only where the currency has a minor unit, and
 * only to as many places as that unit has. It is the same statement `step`
 * would make, in the vocabulary this input type actually speaks, and unlike
 * `step` it cannot be satisfied by a rounded value.
 *
 * The form sets `noValidate`, so this does not block submission: the authority
 * is parseMajorToMinor, which mirrors the server's rule and produces the
 * message. The attribute is still worth carrying, because it is the
 * machine-readable version of the same constraint, and it is what a user agent
 * reads when it decides which keypad to offer.
 */
export function amountPattern(currency: Currency): string {
  const decimals = getCurrencyDecimals(currency);
  // XAF and XOF: digits only. A decimal point is not a formatting preference
  // here, it is a unit that does not exist.
  return decimals === 0 ? '[0-9]+' : `[0-9]+([.][0-9]{1,${decimals}})?`;
}
