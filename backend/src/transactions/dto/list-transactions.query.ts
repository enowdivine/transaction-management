import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { BlankAsAbsent } from './blank-as-absent.decorator.js';
import { TransactionFiltersQuery } from './transaction-filters.query.js';

export const DEFAULT_PAGE_SIZE = 20;

/**
 * The hard ceiling on a page.
 *
 * Not a suggestion. Every row carries a BigInt, a timestamp and free text, so
 * `pageSize=100000` is one request that reads the whole table, serialises it,
 * and holds it in memory while the event loop is blocked on JSON encoding.
 * The cap is the thing that stops a dashboard bug, or a bored caller, from
 * taking the API down.
 */
export const MAX_PAGE_SIZE = 100;

/**
 * The hard ceiling on the page NUMBER, and why there has to be one.
 *
 * ── THE 500 THIS REPLACES ─────────────────────────────────────────────────
 * `page` was bounded below by `@Min(1)` and not above at all, and the offset
 * handed to the database is `(page - 1) * pageSize`. `?page=1e21` passed
 * `@IsInt`, because `Number.isInteger(1e21)` is true, and produced an offset
 * of 2e22, which no 64-bit integer holds. Prisma refused the argument and the
 * caller was told the server had broken. It had not: the request was wrong,
 * and the honest answer to a wrong request is a 400. This is the same class of
 * defect as handing a malformed UUID to Postgres, which the ParseUUIDPipe on
 * the detail route already guards against.
 *
 * ── WHY THIS PARTICULAR NUMBER ────────────────────────────────────────────
 * It is the largest page whose offset is still an exact JavaScript integer,
 * computed against the largest page size. Above it, `(page - 1) * pageSize` is
 * evaluated as a double and the offset this service asks for stops being the
 * offset it computed. That is the same rule the amount field enforces, for the
 * same reason: a numeric input is only accepted when it survives the
 * arithmetic performed on it. Deriving the bound rather than picking a round
 * number means it stays correct if MAX_PAGE_SIZE changes.
 *
 * It is absurdly large for a dashboard, and that is fine. The job of this
 * bound is to keep nonsense out of the database, not to guess how deep a
 * reviewer will page; a request beyond the last page already answers with an
 * empty `data` and a `meta` that states the real total.
 */
export const MAX_PAGE = Math.floor(Number.MAX_SAFE_INTEGER / MAX_PAGE_SIZE);

/**
 * Sorts the API will perform, as an allow-list.
 *
 * ── WHY NOT PASS THE CLIENT'S FIELD NAME STRAIGHT TO `orderBy` ────────────
 * Because then the caller chooses which column Postgres sorts by, and the
 * columns worth sorting are the ones with an index behind them. `createdAt`
 * and `amountMinor` are cheap; an arbitrary field is a sequential scan plus a
 * sort on every page. An allow-list keeps the query plans knowable, and it
 * also means a renamed column breaks at compile time rather than at runtime.
 */
export const SORT_OPTIONS = {
  'createdAt:desc': { createdAt: 'desc' },
  'createdAt:asc': { createdAt: 'asc' },
  'amountMinor:desc': { amountMinor: 'desc' },
  'amountMinor:asc': { amountMinor: 'asc' },
} as const satisfies Record<
  string,
  { createdAt: 'asc' | 'desc' } | { amountMinor: 'asc' | 'desc' }
>;

export type SortOption = keyof typeof SORT_OPTIONS;

/** Newest first: what a reviewer working a queue wants to see. */
export const DEFAULT_SORT: SortOption = 'createdAt:desc';

/**
 * Extends the shared filters rather than redeclaring them, so `search` and
 * `status` mean the same thing on the list and on the stats endpoint by
 * construction. class-validator and @nestjs/swagger both read inherited
 * metadata, so the base class's rules and documentation apply here unchanged.
 */
export class ListTransactionsQuery extends TransactionFiltersQuery {
  /* Query strings are text, so `@Type(() => Number)` is needed for the numeric
     filters. It is declared per field rather than switching the global pipe to
     `enableImplicitConversion`, which would also coerce elsewhere: implicit
     conversion turns `amountMinor: "abc"` into NaN and then lets `@IsInt`
     report a confusing error, and it silently changes the meaning of every
     future DTO added to this codebase. */
  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE, default: 1 })
  @IsOptional()
  @BlankAsAbsent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  /* Bounded above as well as below. See MAX_PAGE: an unbounded page number was
     a 500, and the two bounds now behave the same way, which is the point. */
  @Max(MAX_PAGE, { message: `page cannot exceed ${MAX_PAGE}` })
  page?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    default: DEFAULT_PAGE_SIZE,
  })
  @IsOptional()
  @BlankAsAbsent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  /* Rejected rather than clamped, and `page`, `sort` and `status` all do the
     same: an out-of-range or unrecognised value is a 400 on every field of
     this query, never a silent substitution. A caller that asks for 500 and is
     handed 100 without being told will compute `totalPages` from the size it
     asked for, page past the end, and quietly skip rows. A 400 is the only
     answer that cannot be misread. The one thing that IS defaulted rather than
     refused is an absent value, including the empty-string spelling of absent;
     see BlankAsAbsent. */
  @Max(MAX_PAGE_SIZE, {
    message: `pageSize cannot exceed ${MAX_PAGE_SIZE}`,
  })
  pageSize?: number;

  @ApiPropertyOptional({
    enum: Object.keys(SORT_OPTIONS),
    default: DEFAULT_SORT,
  })
  @IsOptional()
  @BlankAsAbsent()
  /* Matched exactly, like `status` and `currency`. An unrecognised sort is a
     400 rather than a fall back to the default, for the reason given on
     `pageSize`: a caller that believes it sorted by amount and was given
     newest-first has no way to notice. */
  @IsIn(Object.keys(SORT_OPTIONS), {
    message: `sort must be one of: ${Object.keys(SORT_OPTIONS).join(', ')}`,
  })
  sort?: SortOption;
}
