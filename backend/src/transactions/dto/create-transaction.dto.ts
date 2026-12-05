import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  type SupportedCurrency,
} from '../domain/currencies.js';
import { MAX_AMOUNT_MINOR } from '../domain/minor-units.js';
import { IsAmountMinor } from './amount-minor.decorator.js';

export class CreateTransactionDto {
  /**
   * The amount in MINOR UNITS. 1500 means 15.00.
   *
   * ── WHY THE CLIENT SENDS MINOR UNITS AND NOT "15.00" ──────────────────
   * A decimal string at the API boundary forces every caller and this service
   * to agree on how many decimal places the currency has, and they disagree:
   * XAF has none, USD has two, and a client that sends "15.00 XAF" means
   * something different from what it thinks. Minor units remove the question.
   *
   * ── WHY BOTH A STRING AND A JSON NUMBER ARE ACCEPTED ──────────────────
   * Because the response emits a STRING. An API that will not accept the
   * representation it produces cannot round-trip its own data, which is the
   * first thing a client does: read a transaction, change the description,
   * send it back. The string is the canonical form, for the reason given on
   * TransactionResponseDto.amountMinor, and it is accepted here.
   *
   * A JSON number is accepted too, because 150000 is what a caller writes by
   * hand and refusing it would be pedantry, but only up to
   * Number.MAX_SAFE_INTEGER. Above that the number was rounded to the nearest
   * double before this process saw the request, so the value the caller meant
   * no longer exists to be stored. That asymmetry between the two forms is not
   * an inconsistency: it is the limit of the representation the caller chose,
   * and the error message says so and names the string form.
   *
   * The whole parse, both forms, every rejection and every message, is in
   * parseAmountMinor. Nothing here or in the service calls `Number()` on it.
   */
  @ApiProperty({
    description: `Amount in minor units (1500 = 15.00). Greater than zero, at most ${MAX_AMOUNT_MINOR}, which is the maximum of the BIGINT column. Send a decimal string, which is the form responses use and the only form that carries values above ${Number.MAX_SAFE_INTEGER}, or a JSON integer up to ${Number.MAX_SAFE_INTEGER}.`,
    /* `oneOf` rather than a single type, so a generated client is told both
       forms are legal instead of discovering the other one in production. */
    oneOf: [
      { type: 'string', pattern: '^[1-9][0-9]*$', example: '2500000' },
      {
        type: 'integer',
        minimum: 1,
        maximum: Number.MAX_SAFE_INTEGER,
        example: 2500000,
      },
    ],
  })
  @IsAmountMinor()
  /* A bigint, not a number: the service and the column both reason in 64-bit
     integers, and the DTO is the boundary where the wire form becomes one. */
  amountMinor: bigint;

  /**
   * ISO 4217 code, uppercase, from the supported set.
   *
   * ── WHY LOWERCASE IS A 400 AND NOT NORMALISED ─────────────────────────
   * The test that matters is the round-trip one, and it passes: every response
   * carries `"XAF"`, and `"XAF"` is accepted. Nothing the API emits is refused
   * here, so a client can send back what it was given.
   *
   * Beyond that, an API that silently repairs its input leaves the caller
   * believing it sent something it did not, and a 400 naming the accepted
   * values is more useful than a quiet fix. The same choice is made for
   * `status` and `sort` on the query DTOs, which are also matched exactly, so
   * case sensitivity is a property of this API rather than of this field.
   */
  @ApiPropertyOptional({
    description: `ISO 4217 code. Defaults to ${DEFAULT_CURRENCY}.`,
    enum: SUPPORTED_CURRENCIES,
    default: DEFAULT_CURRENCY,
  })
  @IsOptional()
  @IsIn(SUPPORTED_CURRENCIES, {
    message: `currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}`,
  })
  currency?: SupportedCurrency;

  /** Free text shown in the dashboard and searchable. */
  @ApiPropertyOptional({
    description: 'Human description, searchable alongside the reference.',
    example: 'Payout to merchant 4471, batch 2026-12-04',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  /* Note what is NOT here: `reference` and `status`. Both are server-owned.
     `reference` is generated here so a caller cannot pick one that collides
     with, or impersonates, another transaction, and `status` always starts
     PENDING because "create something already approved" is the shape every
     approval-bypass bug takes. `forbidNonWhitelisted` on the global pipe
     turns an attempt to send either into a 400 rather than ignoring it. */
}
