import { ApiProperty } from '@nestjs/swagger';

/**
 * Every error this API returns, in one shape.
 *
 * A client that has to branch on the response shape as well as the status code
 * ends up with `error.message ?? error.error ?? error.detail ?? 'unknown'`
 * somewhere, which is how a user comes to see "unknown error". One shape, every
 * time, including for errors raised by the framework rather than by this code.
 */
export class ErrorResponseDto {
  @ApiProperty({ example: 409 })
  statusCode: number;

  @ApiProperty({
    description:
      'Human-readable. An array when several validation rules failed at once, so a form can show every field error rather than the first.',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
    example: 'Transaction is already approved.',
  })
  message: string | string[];

  @ApiProperty({
    description:
      'The HTTP reason phrase, for clients that switch on a stable token.',
    example: 'Conflict',
  })
  error: string;

  @ApiProperty({ format: 'date-time' })
  timestamp: string;

  @ApiProperty({
    description:
      'The request path. Present so a screenshot of a failed response is enough to find the call in the logs.',
    example: '/api/transactions/9f1c.../approve',
  })
  path: string;
}
