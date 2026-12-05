import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * The body of an approve or reject call.
 *
 * One DTO for both, because the two decisions take the same input. Splitting
 * it into ApproveDto and RejectDto would be two identical classes that drift
 * the moment somebody edits one of them.
 */
export class DecideTransactionDto {
  /**
   * Why the decision was made. Optional, because an approval usually needs no
   * explanation while a rejection usually does, and forcing a reason on both
   * produces a history table full of "ok".
   */
  @ApiPropertyOptional({
    description: 'Reason recorded in the status history.',
    example: 'Beneficiary account could not be verified',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  /* Trim, then treat an all-whitespace reason as absent. This is the one
     normalisation worth doing: `reason: "   "` is not a reason, and storing it
     would make the history row look explained when it is not. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  reason?: string;
}
