import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TransactionStatus } from '@prisma/client';

export class StatusHistoryEntryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiPropertyOptional({
    enum: TransactionStatus,
    nullable: true,
    description: 'Null on the creation entry, which has no previous state.',
  })
  fromStatus: TransactionStatus | null;

  @ApiProperty({ enum: TransactionStatus })
  toStatus: TransactionStatus;

  @ApiPropertyOptional({ nullable: true })
  reason: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

export class TransactionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'TXN-7K4MQ9XZB2' })
  reference: string;

  /**
   * The amount in minor units, AS A STRING.
   *
   * ── WHY A STRING AND NOT A NUMBER ─────────────────────────────────────
   * The column is a 64-bit integer. A JSON number is a double, so every value
   * above 2^53-1 is rounded to the nearest representable one, by the sender,
   * by `JSON.parse` in the browser, and by any intermediary that reparses the
   * body. Nothing raises an error: the amount is simply wrong by a few units.
   * In a payments system that surfaces as a reconciliation break weeks later,
   * against a ledger that cannot be reconstructed.
   *
   * A string crosses the wire exactly. The client converts once, deliberately,
   * with a type it has chosen. The cost is that the client cannot do
   * arithmetic on the raw field, which is the correct amount of friction for
   * money.
   *
   * ── AND THE CREATE ENDPOINT ACCEPTS THIS EXACT STRING BACK ────────────
   * Which is the other half of the decision, and the half that is easy to
   * forget: a field emitted in a representation the API will not accept cannot
   * be round-tripped, so a client that reads a transaction, edits it and sends
   * it back gets a 400 on data this service itself produced. See
   * CreateTransactionDto.amountMinor; the end-to-end suite asserts the round
   * trip at a value above 2^53, where a number form cannot pass.
   */
  @ApiProperty({
    type: String,
    example: '2500000',
    description:
      'Amount in minor units. A decimal string, not a JSON number, so 64-bit values survive the round trip.',
  })
  amountMinor: string;

  @ApiProperty({ example: 'XAF', minLength: 3, maxLength: 3 })
  currency: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiProperty({ enum: TransactionStatus })
  status: TransactionStatus;

  /**
   * What this transaction may still become.
   *
   * Served from the same state machine the write path enforces, so the client
   * does not reimplement the lifecycle to decide whether to render an Approve
   * button. When the lifecycle grows a state, the UI follows without a
   * release.
   */
  @ApiProperty({ enum: TransactionStatus, isArray: true })
  allowedTransitions: readonly TransactionStatus[];

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;

  /**
   * Present on the detail and decision responses, absent from list rows.
   *
   * Not optional-by-accident: a list of 100 transactions with their full
   * timelines is a response several times larger than the page the dashboard
   * actually renders, and it costs a second query per row.
   */
  @ApiPropertyOptional({ type: [StatusHistoryEntryDto] })
  statusHistory?: StatusHistoryEntryDto[];
}

export class PaginationMetaDto {
  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  pageSize: number;

  @ApiProperty({
    example: 137,
    description: 'Rows matching the filters, across all pages.',
  })
  total: number;

  @ApiProperty({ example: 7 })
  totalPages: number;
}

export class PaginatedTransactionsDto {
  @ApiProperty({ type: [TransactionResponseDto] })
  data: TransactionResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta: PaginationMetaDto;
}
