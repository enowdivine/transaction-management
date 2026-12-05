import { ApiPropertyOptional } from '@nestjs/swagger';
import { TransactionStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { BlankAsAbsent } from './blank-as-absent.decorator.js';

/**
 * The filters that select WHICH transactions an endpoint is talking about.
 *
 * ── WHY THIS IS ITS OWN CLASS ─────────────────────────────────────────────
 * Two endpoints describe the same set of rows in different ways: the list
 * returns a page of them, the stats endpoint summarises them. The selection is
 * the part they share, and the pagination and sort are the part they do not,
 * so the selection is the part that gets extracted.
 *
 * The alternative, handing `ListTransactionsQuery` to the stats endpoint,
 * would make `GET /transactions/stats?page=4&sort=amountMinor:desc` a valid
 * request with no meaning. `forbidNonWhitelisted` on the global pipe turns
 * that into a 400 instead, because the stats query really does not have those
 * fields. An endpoint that accepts a parameter it ignores teaches the caller
 * that the parameter works.
 *
 * ── WHY EVERY FIELD HERE CARRIES `@BlankAsAbsent()` ───────────────────────
 * So that `?search=&status=` means the same thing on both endpoints as it does
 * field by field: nothing is being filtered. See BlankAsAbsent for the four
 * different answers these parameters used to give to one request.
 */
export class TransactionFiltersQuery {
  /** Case-insensitive substring of the reference or the description. */
  @ApiPropertyOptional({ example: 'TXN-7K' })
  @IsOptional()
  @BlankAsAbsent()
  @IsString()
  /* Bounded because the value becomes a LIKE pattern. An unbounded search term
     is a cheap way to make Postgres do expensive work. */
  @MaxLength(100)
  search?: string;

  /**
   * Matched exactly, in the spelling the responses use.
   *
   * `?status=pending` is a 400 rather than being upper-cased, which is the
   * same choice CreateTransactionDto.currency makes and for the same reason.
   * The round-trip property is what matters and it holds: every response
   * carries `"PENDING"`, and `"PENDING"` is what this accepts.
   */
  @ApiPropertyOptional({ enum: TransactionStatus })
  @IsOptional()
  @BlankAsAbsent()
  @IsEnum(TransactionStatus)
  status?: TransactionStatus;
}
