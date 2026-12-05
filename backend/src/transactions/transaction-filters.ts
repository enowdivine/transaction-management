import type { Prisma } from '@prisma/client';
import type { TransactionFiltersQuery } from './dto/transaction-filters.query.js';

/**
 * The one translation from API filters to a Prisma WHERE clause.
 *
 * ── WHY THIS IS SHARED AND NOT COPIED ─────────────────────────────────────
 * The list endpoint and the stats endpoint answer two questions about the same
 * set of rows: "show me this page of it" and "summarise it". If each built its
 * own WHERE clause, the first change to search behaviour, a trimmed term, a
 * third searchable column, a soft-delete flag, would land in one of them and
 * the dashboard would show a total that disagrees with the rows under it. That
 * disagreement is impossible to debug from the UI and trivial to prevent here.
 *
 * So there is exactly one builder, and a filter added to
 * TransactionFiltersQuery has exactly one place to be honoured.
 */
export function buildTransactionWhere(
  filters: TransactionFiltersQuery,
): Prisma.TransactionWhereInput {
  return {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.search
      ? {
          /* Reference or description. `mode: 'insensitive'` compiles to
             ILIKE '%term%', which no btree index can serve because of the
             leading wildcard, so this is a sequential scan. Fine at
             dashboard scale and deliberately not optimised further here.
             The next step, once the table is large, is a pg_trgm GIN index
             on both columns, or a generated tsvector if the requirement
             turns into real full-text search. Guessing which is premature. */
          OR: [
            { reference: { contains: filters.search, mode: 'insensitive' } },
            { description: { contains: filters.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}
