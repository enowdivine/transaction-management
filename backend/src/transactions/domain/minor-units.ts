/**
 * Reading an amount in minor units off the wire, exactly.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHY THIS IS A DOMAIN MODULE AND NOT THREE LINES IN THE DTO
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The API emits `amountMinor` as a decimal STRING, because the column is a
 * 64-bit integer and a JSON number is a double: every value above 2^53 - 1 is
 * silently rounded by the sender, by `JSON.parse`, and by any proxy that
 * reparses the body. See TransactionResponseDto.amountMinor for that argument.
 *
 * An API that emits a string and refuses to accept one back is broken in the
 * most basic way available: a client cannot round-trip its own data. So both
 * forms are accepted, and the parsing of both lives here, in one function,
 * with one set of rules and one set of messages. The DTO decorates a field
 * with it; the service never sees anything but a `bigint`.
 *
 * ── THE RULE THAT MAKES THE STRING PATH WORTH HAVING ──────────────────────
 * The string form exists so that values above 2^53 - 1 survive. Validating it
 * by converting to a number first would throw that away and reintroduce the
 * exact bug the string exists to prevent, while still appearing to work for
 * every small test value. So the string is validated AS TEXT (digits only) and
 * then handed to `BigInt`, which is arbitrary precision. `Number` is not
 * called anywhere on this path.
 */

import { minorUnitExponent } from './currencies.js';

/**
 * The largest amount this API will accept, and why it is this number.
 *
 * ── WHY THE COLUMN'S BOUND, NOT A SMALLER ONE ─────────────────────────────
 * 9223372036854775807 is the maximum of a signed 64-bit integer, which is what
 * `BIGINT` holds. Bounding lower would reject values the schema can store and
 * the string form can carry losslessly, which is an arbitrary API limit the
 * caller cannot discover from the data model. Bounding higher, or not at all,
 * hands the problem to Postgres, which answers with an error naming the column
 * and a type: the caller is told the server broke, or is shown the schema.
 * Rejecting at the edge, with the number in the message, is the only answer
 * that is both honest and useful.
 *
 * ── WHY THIS IS NOT A BUSINESS LIMIT ──────────────────────────────────────
 * 9.2 quintillion XAF is not a transaction anybody will make, and this bound
 * is not pretending to be a policy. A real per-transaction cap depends on the
 * currency, the rail and the customer's limits, it changes without a deploy,
 * and it belongs in a policy layer that can say WHICH limit was exceeded. This
 * is the serialisation boundary, so it enforces the one thing it actually
 * knows: what the storage can hold.
 */
export const MAX_AMOUNT_MINOR = 9_223_372_036_854_775_807n;

/**
 * The outcome of a parse: either a value, or a sentence explaining the refusal.
 *
 * A result type rather than a thrown error, because both callers need the
 * failure as data. class-transformer runs inside the ValidationPipe, where a
 * throw becomes a 500 rather than the 400 this is, and class-validator needs
 * the reason as a string to put in the `message` array alongside every other
 * field's errors.
 */
export type ParsedAmountMinor =
  | { readonly ok: true; readonly value: bigint }
  | { readonly ok: false; readonly reason: string };

/** Exactly the canonical form: one or more decimal digits, nothing else. */
const DIGITS_ONLY = /^[0-9]+$/;

/** A radix prefix, which `BigInt` would happily accept and nobody meant. */
const RADIX_PREFIX = /^0[xXoObB]/;

/**
 * Scientific notation, matched as a whole rather than by looking for an "e".
 *
 * "fifteen" contains an e and is not an exponent, and telling its sender to
 * write the number out in full would be a confusing answer to a different
 * mistake.
 */
const EXPONENT_NOTATION = /^[0-9]+[eE][-+]?[0-9]+$/;

/**
 * Turn whatever arrived into a bounded `bigint`, or say why it cannot be one.
 *
 * Accepts a decimal string (canonical, and the form this API emits), a JSON
 * number within the safe integer range, and a `bigint` for the sake of callers
 * inside the process. Everything else is refused with a message naming the
 * problem rather than restating the rule.
 */
export function parseAmountMinor(raw: unknown): ParsedAmountMinor {
  if (typeof raw === 'string') {
    return fromString(raw);
  }

  if (typeof raw === 'number') {
    return fromNumber(raw);
  }

  if (typeof raw === 'bigint') {
    /* Already parsed. This branch is reached twice in normal operation: the
       transform converts the body value, and the validator then re-parses the
       transformed instance to decide whether it passed. Keeping the function
       idempotent is what lets those two be the same function. */
    return bound(raw);
  }

  return fail(
    'amountMinor must be a whole number of minor units, sent either as a JSON number (150000) or as a decimal string ("150000")',
  );
}

function fromString(raw: string): ParsedAmountMinor {
  if (raw.length === 0) {
    return fail(
      'amountMinor must not be empty. Send the minor units as digits, for example "150000"',
    );
  }

  /* Checked before the digit test so the message can name the real problem.
     `BigInt(" 150000 ")` actually succeeds, which is precisely why trimming
     and accepting would be wrong: it would make two spellings of the same
     request valid and only one of them is the form this API returns. */
  if (raw.trim() !== raw) {
    return fail(
      'amountMinor must not be padded with whitespace. Send "150000", not " 150000 "',
    );
  }

  if (!DIGITS_ONLY.test(raw)) {
    return fail(explainNonDigits(raw));
  }

  /* One canonical spelling per amount. "0150000" is not ambiguous, but it is
     not what any response from this API contains, and accepting input the API
     will never emit is how two clients come to disagree about whether a
     reference-equality check on the field is safe. */
  if (raw.length > 1 && raw.startsWith('0')) {
    return fail(
      'amountMinor must not have leading zeroes. "0150000" and "150000" are the same amount, and "150000" is the form this API returns',
    );
  }

  /* `BigInt`, never `Number`. The string form exists so that values above
     2^53 - 1 survive the wire, and a conversion through a double here would
     silently round exactly the values this path was built to carry. */
  return bound(BigInt(raw));
}

/**
 * Why a string that is not all digits was refused.
 *
 * Each branch names the specific mistake. "amountMinor must be an integer" is
 * true of all of them and tells a caller sending "15.00" nothing it did not
 * already believe about its own input.
 */
function explainNonDigits(raw: string): string {
  if (raw.startsWith('-') || raw.startsWith('+')) {
    return 'amountMinor must be greater than zero and carry no sign. A refund or a reversal is its own transaction, not a negative amount';
  }

  if (raw.includes('.') || raw.includes(',')) {
    return 'amountMinor must be a whole number of MINOR units, so it has no decimal separator. 15.00 XAF is 1500';
  }

  if (EXPONENT_NOTATION.test(raw)) {
    return 'amountMinor must be written out in full, not in exponent notation. Send "100000", not "1e5"';
  }

  if (RADIX_PREFIX.test(raw)) {
    return 'amountMinor must be decimal digits. Hexadecimal, octal and binary forms such as "0x10" are not accepted';
  }

  return 'amountMinor must contain only the digits 0 to 9, for example "150000"';
}

function fromNumber(raw: number): ParsedAmountMinor {
  /* JSON cannot carry NaN or Infinity, so this guards the in-process callers
     rather than the HTTP boundary. It is first because every check below it
     reads as a lie about a non-finite value. */
  if (!Number.isFinite(raw)) {
    return fail('amountMinor must be a finite whole number of minor units');
  }

  if (!Number.isInteger(raw)) {
    return fail(
      'amountMinor must be a whole number of minor units. Minor units are already the smallest unit the currency has, so 1.5 of one does not exist',
    );
  }

  /* ── THE CASE THAT CANNOT BE SALVAGED ─────────────────────────────────
     A JSON number above 2^53 - 1 was rounded to the nearest double before
     this process ever saw it: `JSON.parse('{"a":9007199254740993}')` yields
     9007199254740992, and nothing anywhere raised an error. The original
     digits are gone, so accepting the value would store a figure the caller
     never sent, in a money column, with no trace. Refusing it and naming the
     string form is the only honest answer. */
  if (!Number.isSafeInteger(raw)) {
    return fail(
      `amountMinor above ${Number.MAX_SAFE_INTEGER} cannot be sent as a JSON number: it has already been rounded to the nearest double before reaching the server, so the value you meant is no longer recoverable. Send it as a decimal string instead, for example "${MAX_AMOUNT_MINOR}"`,
    );
  }

  /* Lossless by construction: a safe integer converts to a bigint exactly. */
  return bound(BigInt(raw));
}

/** The range rules, which are the same whichever form the value arrived in. */
function bound(value: bigint): ParsedAmountMinor {
  if (value <= 0n) {
    return fail(
      'amountMinor must be greater than zero. A transaction that moves nothing is not a transaction, and a reversal is a separate entry rather than a negative amount',
    );
  }

  if (value > MAX_AMOUNT_MINOR) {
    return fail(
      `amountMinor must not be greater than ${MAX_AMOUNT_MINOR}, which is the largest value the 64-bit amount column can hold`,
    );
  }

  return { ok: true, value };
}

function fail(reason: string): ParsedAmountMinor {
  return { ok: false, reason };
}

/**
 * Write a minor-unit amount out as a decimal, for a human to read.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHY THIS IS THE MIRROR OF parseAmountMinor AND LIVES BESIDE IT
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Reading an amount off the wire and writing one out for a person are the same
 * decision seen from two sides, and both have to agree about where the decimal
 * point goes. Keeping them in one file means a currency whose exponent changes
 * is a one-line change in `CURRENCY_MINOR_UNIT_EXPONENTS` that both halves
 * pick up.
 *
 * ── WHY BigInt ARITHMETIC AND NOT A DIVISION BY 100 ───────────────────────
 * `Number(amountMinor) / 100` is the obvious implementation and it is wrong
 * twice over: the conversion rounds anything above 2^53 - 1, and binary
 * division introduces a representation error at exactly the digit a reviewer
 * is reconciling against. Integer division and a remainder are exact at every
 * magnitude the column can hold, including its maximum.
 *
 * ── WHY NO THOUSANDS SEPARATOR ────────────────────────────────────────────
 * This value's first destination is a CSV cell. A comma separator would need
 * quoting, a space separator is a non-breaking space in most locales and
 * breaks numeric parsing, and either one makes the number locale-dependent
 * when the whole point of the column is that two people reading the same file
 * see the same figure. The spreadsheet applies display formatting; the file
 * carries the value.
 *
 * Returns null when the currency's exponent is unknown, because there is no
 * honest place to put the decimal point. See minorUnitExponent.
 */
export function formatMinorUnits(
  amountMinor: bigint,
  currency: string,
): string | null {
  const exponent = minorUnitExponent(currency);
  if (exponent === null) {
    return null;
  }

  if (exponent === 0) {
    /* No minor unit, so the integer IS the amount. XAF 150000 is 150000 XAF,
       not 1500.00, and printing two zeroes after it would invent a precision
       the currency does not have. */
    return amountMinor.toString();
  }

  /* Split the sign off first. Integer division in JavaScript truncates toward
     zero for BigInt as it does for numbers, so -1505n / 100n is -15n and
     -1505n % 100n is -5n: formatting those directly yields "-15.-5". Amounts
     this API creates are positive (parseAmountMinor refuses the rest), but the
     column is a signed BIGINT and this function is also what an imported row
     would go through, so the case is handled rather than assumed away. */
  const negative = amountMinor < 0n;
  const magnitude = negative ? -amountMinor : amountMinor;

  const divisor = 10n ** BigInt(exponent);
  const major = magnitude / divisor;
  const minor = magnitude % divisor;

  return `${negative ? '-' : ''}${major}.${minor.toString().padStart(exponent, '0')}`;
}
