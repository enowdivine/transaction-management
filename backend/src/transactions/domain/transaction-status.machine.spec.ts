import { TransactionStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  allowedTransitionsFrom,
  canTransition,
  DECISION_STATUSES,
  explainRefusal,
} from './transaction-status.machine.js';

/**
 * ── WHY THIS TABLE IS WRITTEN OUT AGAIN HERE ──────────────────────────────
 * It looks like a copy of the map inside the machine, and that is the point.
 * Asserting `canTransition(a, b) === ALLOWED_TRANSITIONS[a].includes(b)` would
 * be a tautology: it would pass for any map, including one where somebody has
 * just made APPROVED -> REJECTED legal by mistake. An independently written
 * expectation is the only version that fails when the rule changes, which is
 * the only version worth having on a lifecycle that gates money.
 *
 * The matrix is read as [from][to].
 */
const EXPECTED: Record<
  TransactionStatus,
  Record<TransactionStatus, boolean>
> = {
  PENDING: { PENDING: false, APPROVED: true, REJECTED: true },
  APPROVED: { PENDING: false, APPROVED: false, REJECTED: false },
  REJECTED: { PENDING: false, APPROVED: false, REJECTED: false },
};

/* Derived from the Prisma enum rather than hard-coded, so adding a state to
   the schema makes these tests fail loudly with "undefined is not an object"
   instead of quietly not covering the new state. That failure is the feature:
   a new state must come with a decision about every transition into and out
   of it. */
const ALL_STATUSES = Object.values(TransactionStatus);

describe('transaction status machine', () => {
  it('covers every status in the enum', () => {
    /* Guards the guard. If the enum grows and EXPECTED does not, every loop
       below would still pass by iterating only the statuses it knows about. */
    expect(Object.keys(EXPECTED).sort()).toEqual([...ALL_STATUSES].sort());
  });

  describe('canTransition, over every from/to pair', () => {
    /* A loop rather than a handful of cases, so there is no transition that
       nobody thought about. Three states is nine pairs; the point is that the
       count is the square of the enum and not the number of cases somebody
       felt like writing. */
    for (const from of ALL_STATUSES) {
      for (const to of ALL_STATUSES) {
        const expected = EXPECTED[from][to];

        it(`${expected ? 'allows' : 'refuses'} ${from} -> ${to}`, () => {
          expect(canTransition(from, to)).toBe(expected);
        });
      }
    }
  });

  describe('allowedTransitionsFrom', () => {
    for (const from of ALL_STATUSES) {
      it(`agrees with canTransition for ${from}`, () => {
        /* The two functions read the same map, so this checks they stay
           consistent as that map changes, which is what the API relies on when
           it tells a client which buttons to render. */
        const expected = ALL_STATUSES.filter((to) => EXPECTED[from][to]);
        expect([...allowedTransitionsFrom(from)].sort()).toEqual(
          expected.sort(),
        );
      });
    }

    it('reports both decided states as terminal', () => {
      /* Stated separately because it is a business rule, not an accident of
         the table: an approval is never reversed by editing the row. */
      expect(allowedTransitionsFrom(TransactionStatus.APPROVED)).toHaveLength(
        0,
      );
      expect(allowedTransitionsFrom(TransactionStatus.REJECTED)).toHaveLength(
        0,
      );
    });
  });

  describe('DECISION_STATUSES', () => {
    it('is exactly the set a pending transaction can move into', () => {
      expect([...DECISION_STATUSES].sort()).toEqual(
        [...allowedTransitionsFrom(TransactionStatus.PENDING)].sort(),
      );
    });
  });

  describe('explainRefusal', () => {
    /* Only the refusals are exercised: the function is defined on the failure
       path and calling it for a legal transition would be asserting on a
       sentence that is never shown. */
    for (const from of ALL_STATUSES) {
      for (const to of ALL_STATUSES) {
        if (EXPECTED[from][to]) {
          continue;
        }

        it(`explains ${from} -> ${to} without leaking internals`, () => {
          const message = explainRefusal(from, to);

          expect(message.length).toBeGreaterThan(0);
          /* Ends in a full stop and starts with a capital, because this string
             is rendered verbatim in a toast next to an Approve button. */
          expect(message).toMatch(/^[A-Z].*\.$/s);
          /* No enum shouting at the user, and no identifiers from the
             implementation: a refusal is read by a reviewer in a toast, and
             "transaction_status_history" in that toast is a leak as well as
             gibberish. The prose is allowed to say "transactions". */
          expect(message).not.toMatch(/PENDING|APPROVED|REJECTED/);
          expect(message).not.toMatch(
            /transaction_status_history|prisma|P20\d\d/i,
          );
        });
      }
    }

    it('says "already" when the transaction is in the target state', () => {
      expect(
        explainRefusal(TransactionStatus.APPROVED, TransactionStatus.APPROVED),
      ).toContain('already');
    });

    it('explains a terminal state by naming what is still possible', () => {
      const message = explainRefusal(
        TransactionStatus.REJECTED,
        TransactionStatus.APPROVED,
      );

      expect(message).toContain('rejected');
      expect(message).toContain('pending');
    });
  });
});
