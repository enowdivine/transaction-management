import {
  TransactionStatus,
  type Transaction,
  type TransactionStatusHistory,
} from '@prisma/client';
import { allowedTransitionsFrom } from './domain/transaction-status.machine.js';
import type {
  StatusHistoryEntryDto,
  TransactionResponseDto,
} from './dto/transaction-response.dto.js';
import type {
  PendingByCurrencyDto,
  TransactionStatsDto,
} from './dto/transaction-stats.dto.js';

type TransactionWithHistory = Transaction & {
  statusHistory: TransactionStatusHistory[];
};

/**
 * The single place a database row becomes an API response.
 *
 * ── WHY A MAPPER AND NOT A BigInt SERIALISATION INTERCEPTOR ───────────────
 * The obvious fix for "JSON.stringify throws on BigInt" is one of two global
 * hacks: patch `BigInt.prototype.toJSON`, or add an interceptor that walks
 * every response object converting BigInts to strings. Both work. Both are
 * wrong here.
 *
 * Patching the prototype changes the behaviour of every library in the
 * process, including ones that log or hash objects, and it is invisible at the
 * call site: a reader of this service cannot tell why the amount is a string.
 * A walking interceptor has the same invisibility plus a per-response
 * recursive traversal, and it makes the response type a lie, because the
 * controller's declared return type still says BigInt.
 *
 * Explicit mapping costs a few lines and buys a response shape that is
 * checked by the compiler, a conversion that happens exactly where a reviewer
 * looks for it, and no action at a distance. It also makes the
 * list-versus-detail difference (history included or not) a type, not a
 * convention.
 */
export function toTransactionResponse(
  row: Transaction,
): TransactionResponseDto {
  return {
    id: row.id,
    reference: row.reference,
    /* The one conversion this whole file exists for. See the field's comment
       in TransactionResponseDto for why it is a string. */
    amountMinor: row.amountMinor.toString(),
    currency: row.currency,
    description: row.description,
    status: row.status,
    allowedTransitions: allowedTransitionsFrom(row.status),
    /* ISO 8601 with an offset, stated rather than relied upon. `JSON.stringify`
       would call `Date.toJSON` and produce the same text, but then the response
       type would claim `Date` while the wire carries a string, and every client
       generated from the OpenAPI document would be wrong. */
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toTransactionDetailResponse(
  row: TransactionWithHistory,
): TransactionResponseDto {
  const response = toTransactionResponse(row);
  /* Assigned rather than spread into a new object. TransactionResponseDto has
     to be a class, because that is what @nestjs/swagger reads @ApiProperty
     from, and spreading a value typed as a class is the pattern that silently
     drops a prototype on the day the value really is an instance. Nothing here
     is one, but keeping the pattern out of the codebase costs less than
     documenting the exception at every call site. */
  response.statusHistory = row.statusHistory.map(toStatusHistoryEntry);
  return response;
}

function toStatusHistoryEntry(
  entry: TransactionStatusHistory,
): StatusHistoryEntryDto {
  return {
    id: entry.id,
    fromStatus: entry.fromStatus,
    toStatus: entry.toStatus,
    reason: entry.reason,
    createdAt: entry.createdAt.toISOString(),
  };
}

// ───────────────────────────────────────────────────────────────── stats ────

/**
 * One row of `GROUP BY status, currency` with its aggregates.
 *
 * Declared structurally rather than imported from Prisma's generated groupBy
 * payload helper, which is a conditional type parameterised by the exact
 * argument object and is unreadable written out. The compiler still checks the
 * query against this at the call site, so a change to the `by` list or the
 * requested aggregates fails to build rather than failing at runtime.
 */
export type StatusCurrencyGroup = {
  status: TransactionStatus;
  currency: string;
  _count: { _all: number };
  _sum: { amountMinor: bigint | null };
  _min: { createdAt: Date | null };
};

/**
 * Every status at zero. Spread, never mutated in place.
 *
 * Written out rather than built by looping over `Object.values`, because an
 * object literal is checked for exhaustiveness: a new state in the enum breaks
 * this line at compile time, which is the only reliable moment to notice that
 * the stats response is now missing a key.
 */
const ZEROED_STATUS_COUNTS: Readonly<Record<TransactionStatus, number>> = {
  [TransactionStatus.PENDING]: 0,
  [TransactionStatus.APPROVED]: 0,
  [TransactionStatus.REJECTED]: 0,
};

/**
 * Fold one `GROUP BY status, currency` result set into the summary response.
 *
 * ── WHY ONE GROUPED QUERY AND NOT THREE AGGREGATES ────────────────────────
 * The three figures the dashboard needs, counts per status, pending value per
 * currency, and the oldest pending timestamp, are all derivable from a single
 * grouping on (status, currency). Counting per status is the row counts added
 * up across currencies; the pending value is the subset of rows whose status is
 * PENDING; the oldest pending instant is the smallest of those rows' per-group
 * minimums. So the database is asked once and this function does the rest.
 *
 * The fold is cheap and bounded, not a reimplementation of aggregation in
 * JavaScript: the result set has at most one row per (status, currency) pair,
 * which the enum and the supported-currency allow-list cap at 15. Nothing here
 * sums money across groups, only counts and a minimum, both of which are exact
 * in a JavaScript number.
 */
export function toTransactionStatsResponse(
  groups: readonly StatusCurrencyGroup[],
): TransactionStatsDto {
  const countsByStatus = { ...ZEROED_STATUS_COUNTS };
  /* Entries keep the query's order, which is currency-ascending within a
     status, so no second sort is needed here. */
  const pendingByCurrency: PendingByCurrencyDto[] = [];
  let oldestPendingCreatedAt: Date | null = null;

  for (const group of groups) {
    /* A row count, so adding across currencies is meaningful. Adding the
       AMOUNTS across currencies would not be, and is the one thing this
       function must never do. */
    countsByStatus[group.status] += group._count._all;

    if (group.status !== TransactionStatus.PENDING) {
      continue;
    }

    pendingByCurrency.push({
      currency: group.currency,
      /* `_sum` is typed nullable because SUM over no rows is NULL in SQL. A
         group only exists here because at least one row produced it, and
         `amountMinor` is NOT NULL, so the null branch is unreachable; zero is
         the only value it could mean if it ever were reached. The conversion
         to a string is the one that matters, and it is the same decision the
         single-transaction mapper above makes, for a stronger reason: see
         PendingByCurrencyDto.amountMinor on sums overflowing where rows do
         not. */
      amountMinor: (group._sum.amountMinor ?? 0n).toString(),
      count: group._count._all,
    });

    /* The oldest pending transaction overall is the earliest of the per-
       currency earliests. Nullable for the same reason as the sum, and
       likewise unreachable for a group that exists. */
    const oldestInGroup = group._min.createdAt;
    if (
      oldestInGroup !== null &&
      (oldestPendingCreatedAt === null ||
        oldestInGroup < oldestPendingCreatedAt)
    ) {
      oldestPendingCreatedAt = oldestInGroup;
    }
  }

  return {
    countsByStatus,
    pendingByCurrency,
    /* Null rather than an epoch or an empty string when nothing is pending.
       The client renders "nothing waiting", and any sentinel date would be
       formatted as a real one by a client that forgot to check. ISO 8601 is
       stated explicitly here for the same reason as on the single-transaction
       mapper: the response type says string, so the wire must carry one. */
    oldestPendingCreatedAt: oldestPendingCreatedAt?.toISOString() ?? null,
  };
}
