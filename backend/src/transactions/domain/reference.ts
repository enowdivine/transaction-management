import { randomInt } from 'node:crypto';

/**
 * The alphabet a reference is drawn from.
 *
 * ── WHY NOT BASE64, A UUID, OR A COUNTER ──────────────────────────────────
 * References get read down a phone line to a support agent and typed back
 * into a terminal. 0/O, 1/I and 1/L are the pairs that get mistyped, so they
 * are not in the alphabet at all; a reference that cannot be misread is worth
 * more than four extra bits of entropy. Uppercase only, for the same reason.
 * U is dropped too, which is Crockford's reason rather than a legibility one:
 * without it a random token cannot spell an obscenity at a customer, and a
 * reference is a string this company prints on statements.
 *
 * A sequential counter would be worse than ugly: it leaks volume (a competitor
 * who makes two transactions a day knows the daily count) and invites anyone
 * holding one reference to guess the neighbouring ones.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** 10 characters of a 29-symbol alphabet, which is about 48.6 bits. */
const TOKEN_LENGTH = 10;

export const REFERENCE_PREFIX = 'TXN-';

/**
 * A human-quotable, unguessable transaction reference.
 *
 * `randomInt` rather than `Math.random`: the value ends up in a customer-facing
 * identifier, and a predictable PRNG lets someone enumerate other people's
 * references. It is also rejection-sampled by Node, so the distribution over
 * the alphabet is uniform, unlike the `% ALPHABET.length` shortcut which
 * quietly favours the first few symbols.
 */
export function generateReference(): string {
  let token = '';
  for (let i = 0; i < TOKEN_LENGTH; i += 1) {
    token += ALPHABET[randomInt(ALPHABET.length)];
  }
  return `${REFERENCE_PREFIX}${token}`;
}
