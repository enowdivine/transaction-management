import { Injectable } from '@nestjs/common';

/** How long a key is remembered. Long enough to cover a client's retry window. */
const TTL_MS = 24 * 60 * 60 * 1000;

/**
 * A bound on the map, so a caller that sends a fresh random key on every
 * request cannot grow it until the process runs out of memory. Oldest keys go
 * first, which is the right loss: a key old enough to be evicted is older than
 * any retry that is still in flight.
 */
const MAX_ENTRIES = 10_000;

/**
 * Remembers which transaction an `Idempotency-Key` already created.
 *
 * ── WHAT THIS IS ──────────────────────────────────────────────────────────
 * The smallest thing that makes the common retry safe. A client POSTs, the
 * response is lost to a timeout or a dropped connection, the client retries
 * with the same key, and it gets the first transaction back instead of a
 * second one. That is the case that actually happens, and on a create endpoint
 * that moves money it is the case that costs real money when it is unhandled.
 *
 * ── WHAT THIS IS NOT, STATED PLAINLY ──────────────────────────────────────
 * This is an in-memory map in one process. It does not cover:
 *
 *  1. A RESTART. The map is gone, so a retry after a deploy creates a second
 *     transaction.
 *  2. MORE THAN ONE INSTANCE. Two pods do not share the map, so a retry that
 *     lands on the other one creates a second transaction. Behind a load
 *     balancer that is the normal case, not the edge case.
 *  3. AN IN-FLIGHT DUPLICATE. The key is recorded only after the insert has
 *     committed. Two requests carrying the same key that arrive within a few
 *     milliseconds of each other both miss the lookup and both create a row.
 *     This narrows the window; it does not close it.
 *  4. REPLAYING THE ORIGINAL RESPONSE BODY. It stores an id and re-reads the
 *     row, so a retry sees the transaction as it is NOW, which may already be
 *     approved. A true idempotent replay returns the first response verbatim.
 *  5. KEY REUSE WITH A DIFFERENT BODY. Stripe answers that with a 422. This
 *     does not notice.
 *
 * ── WHAT PRODUCTION NEEDS INSTEAD ─────────────────────────────────────────
 * A table: `idempotency_key` as the primary key, plus a hash of the request
 * body, a state (`in_progress` / `completed`), the stored response, and an
 * expiry. The first request INSERTs the key in the same database transaction
 * as the row it creates, so the unique constraint, not a cache, is what
 * serialises duplicates. A concurrent duplicate hits the constraint and either
 * waits for the first to finish or is told to retry, which closes (3), and the
 * stored response closes (4). That table was left out deliberately: it is a
 * schema and a lifecycle of its own, and the brief asked for the simple
 * version with its limits named rather than a half-built version of the real
 * one.
 */
@Injectable()
export class IdempotencyStore {
  private readonly entries = new Map<
    string,
    { transactionId: string; expiresAt: number }
  >();

  /** The id this key already created, if it is still remembered. */
  get(key: string): string | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt <= Date.now()) {
      /* Expire on read rather than on a timer. A background sweep would be one
         more thing to shut down cleanly, and nothing here cares about memory
         being reclaimed a few hours late. */
      this.entries.delete(key);
      return undefined;
    }

    return entry.transactionId;
  }

  remember(key: string, transactionId: string): void {
    /* Map iteration order is insertion order, so the first key is the oldest. */
    if (this.entries.size >= MAX_ENTRIES) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) {
        this.entries.delete(oldest.value);
      }
    }

    this.entries.set(key, { transactionId, expiresAt: Date.now() + TTL_MS });
  }
}
