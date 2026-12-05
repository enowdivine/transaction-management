/**
 * The currencies this service will accept.
 *
 * ── WHY AN ALLOW-LIST AND NOT "ANY THREE LETTERS" ─────────────────────────
 * A currency is not a free-text field: it decides which rail the money moves
 * on, which fee table applies, and what a reconciliation file is compared
 * against. Accepting `ZZZ` because it is three characters long means the row
 * is unprocessable later, by which time the client has been told the request
 * succeeded. Rejecting it at the edge keeps the invariant that every stored
 * row is one this system can actually settle.
 *
 * Deliberately short. The list is the set a payments team has signed off, not
 * the ISO 4217 table, and growing it is a conscious act.
 */
export const SUPPORTED_CURRENCIES = [
  'XAF', // Central African CFA franc, the home currency here
  'XOF', // West African CFA franc
  'NGN',
  'USD',
  'EUR',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

/** The currency assumed when a client does not state one. */
export const DEFAULT_CURRENCY: SupportedCurrency = 'XAF';

/**
 * How many of an amount's digits are minor units, per currency.
 *
 * ── WHY THIS TABLE HAS TO EXIST ───────────────────────────────────────────
 * `amountMinor` is an integer of minor units, and the number of minor units in
 * one major unit is a property of the CURRENCY, not of this system. 1500 is
 * 15.00 USD and 1500 XAF. Code that divides every amount by 100 overstates
 * every CFA franc figure by two orders of magnitude, and code that divides
 * none of them understates every dollar figure the same way. Either mistake
 * reads as plausible in a spreadsheet, which is what makes it dangerous.
 *
 * The values are ISO 4217 exponents. XAF and XOF genuinely have none: the
 * centime is not in circulation and prices are whole francs. NGN, USD and EUR
 * have two.
 *
 * ── WHY A TABLE AND NOT Intl.NumberFormat ─────────────────────────────────
 * `Intl` knows these exponents, but reaching it means formatting through a
 * double, which is the one thing a 64-bit money value must never pass through,
 * and its output carries locale separators and currency symbols that a CSV
 * cell must not. The exponent is the only fact needed here, and five entries
 * of it are cheaper and more auditable than a locale lookup.
 */
export const CURRENCY_MINOR_UNIT_EXPONENTS: Readonly<
  Record<SupportedCurrency, number>
> = {
  XAF: 0,
  XOF: 0,
  NGN: 2,
  USD: 2,
  EUR: 2,
};

/**
 * The exponent for a currency code read out of the database, or null when this
 * service does not know it.
 *
 * ── WHY NULL AND NOT A DEFAULT OF 2, OR OF 0 ──────────────────────────────
 * The `currency` column is CHAR(3), so a row carrying something outside the
 * allow-list is possible even though the create DTO refuses one: a data import,
 * a migration, or a second writer added later. Guessing an exponent for such a
 * row would misstate the amount by a factor of 100 in whichever direction the
 * guess went, silently, in a money column. Null forces every caller to decide
 * what to do about not knowing, which is the only safe shape for this answer.
 */
export function minorUnitExponent(currency: string): number | null {
  if (!isSupportedCurrency(currency)) {
    return null;
  }

  return CURRENCY_MINOR_UNIT_EXPONENTS[currency];
}

/**
 * Narrow a database string to a currency this service understands.
 *
 * The cast to `readonly string[]` is the only way to ask `includes` about a
 * value outside the literal union; it widens the HAYSTACK, not the needle, so
 * nothing about the check is weakened.
 */
export function isSupportedCurrency(
  currency: string,
): currency is SupportedCurrency {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(currency);
}
