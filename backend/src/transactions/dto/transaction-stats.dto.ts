import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { TransactionStatus } from '@prisma/client';

/**
 * How many transactions sit in each status.
 *
 * ── WHY EVERY STATUS IS PRESENT, INCLUDING THE ZEROES ─────────────────────
 * `GROUP BY status` returns no row for a status nothing is in, so the obvious
 * implementation omits it. The client then cannot tell "no rejected
 * transactions" from "the API stopped sending this field", and the defensive
 * reading of a missing key is to render nothing rather than a zero. Filling
 * the zeroes server-side makes the response total: three keys, always.
 *
 * ── WHY A CLASS WITH NAMED FIELDS AND NOT A MAP ───────────────────────────
 * `Record<TransactionStatus, number>` would serialise identically, but the
 * OpenAPI document would describe it as an object with arbitrary integer
 * values, and a generated client would have to guess the keys. Naming them
 * puts the three statuses in the contract.
 *
 * `implements Record<TransactionStatus, number>` is the guard that keeps this
 * honest: add a state to the enum and this class stops compiling until the
 * field is added, rather than silently serving a response that is missing it.
 */
export class StatusCountsDto implements Record<TransactionStatus, number> {
  @ApiProperty({ example: 12, description: 'Awaiting a decision.' })
  PENDING: number;

  @ApiProperty({ example: 480 })
  APPROVED: number;

  @ApiProperty({ example: 8 })
  REJECTED: number;
}

/** The pending money in ONE currency. Never a cross-currency figure. */
export class PendingByCurrencyDto {
  @ApiProperty({ example: 'XAF', minLength: 3, maxLength: 3 })
  currency: string;

  /**
   * The pending total in this currency's minor units, AS A STRING.
   *
   * ── WHY A STRING, AND WHY IT MATTERS MORE HERE THAN ON A SINGLE ROW ───
   * Same reason as TransactionResponseDto.amountMinor: a JSON number is a
   * double and rounds silently above 2^53. But note that A SUM CAN OVERFLOW
   * WHERE NO SINGLE ROW DOES, so this field is MORE exposed than a row's
   * amount, not less.
   *
   * It holds whatever the create endpoint accepts. A single amount is bounded
   * at the column's maximum, 9223372036854775807, so one row can already
   * exceed what a JSON number carries; and even back when the create endpoint
   * capped an amount at Number.MAX_SAFE_INTEGER, two such rows added together
   * could not survive one. There is no version of this API in which a number
   * here would be safe.
   *
   * The sum itself is exact end to end: Postgres computes SUM(bigint) as
   * NUMERIC, which has no fixed width, and JavaScript's BigInt is arbitrary
   * precision, so the only lossy step in the whole path would be JSON.
   */
  @ApiProperty({
    type: String,
    example: '48250000',
    description:
      'Sum of pending amounts in this currency, in minor units. A decimal string, not a JSON number: a sum can exceed 2^53 even when every row in it does not.',
  })
  amountMinor: string;

  @ApiProperty({
    example: 7,
    description: 'Pending transactions making up this total.',
  })
  count: number;
}

/**
 * The dashboard header summary.
 *
 * ── WHY THE PENDING VALUE IS AN ARRAY AND NOT A NUMBER ────────────────────
 * Because there is no such thing as the total pending value of a mixed-currency
 * queue. Adding 50,000 XAF to 200 USD produces a figure that is wrong in XAF,
 * wrong in USD and wrong in every other currency, and the fact that it renders
 * as a plausible number is what makes it dangerous: nobody reviews a total that
 * looks fine. Converting to a single reporting currency would be defensible,
 * but it needs an FX rate with a timestamp and a source, which is a feature and
 * not a summary endpoint's business.
 *
 * So the API returns one figure per currency and the client shows them side by
 * side. The shape makes the mistake unrepresentable rather than discouraged.
 */
export class TransactionStatsDto {
  @ApiProperty({ type: StatusCountsDto })
  countsByStatus: StatusCountsDto;

  @ApiProperty({
    type: [PendingByCurrencyDto],
    description:
      'One entry per currency that has pending rows, ordered by currency. Empty when nothing is pending.',
  })
  pendingByCurrency: PendingByCurrencyDto[];

  /**
   * When the longest-waiting pending transaction was created, or null when
   * nothing is pending.
   *
   * ── WHY A TIMESTAMP AND NOT "oldest waiting 6 days" ──────────────────────
   * A pre-formatted string is correct for exactly as long as it takes to
   * render. A dashboard left open overnight would still read "6 days" in the
   * morning, and the server cannot know the viewer's locale, timezone or
   * rounding preference anyway. Sending the instant lets the client phrase it,
   * re-phrase it on a timer, and show the exact date on hover.
   */
  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    example: '2026-11-28T09:12:44.117Z',
    description:
      'Creation time of the oldest pending transaction. Null when none is pending.',
  })
  oldestPendingCreatedAt: string | null;
}
