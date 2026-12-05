import {
  Controller,
  Get,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service.js';

export class HealthResponseDto {
  /* Literal types, not plain strings. There is no "degraded" value, because a
     degraded instance answers 503 here rather than 200 with a sad body: see
     the comment on the handler. */
  @ApiProperty({ enum: ['ok'] })
  status: 'ok';

  @ApiProperty({ enum: ['up'] })
  database: 'up';

  @ApiProperty({ example: 3612 })
  uptimeSeconds: number;

  @ApiProperty({ format: 'date-time' })
  timestamp: string;
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'Liveness and dependency check',
    description:
      'Returns 200 only if the database answers. Returns 503 otherwise, so an orchestrator takes the instance out of rotation.',
  })
  @ApiServiceUnavailableResponse({
    description: 'The database did not answer.',
  })
  async check(): Promise<HealthResponseDto> {
    /* ── WHY THIS TOUCHES THE DATABASE ──────────────────────────────────────
       A health check that returns `{ status: 'ok' }` from a constant is
       checking that Express is listening, which was never the thing that
       breaks. The failure that matters is a process that is up while its
       connection pool is exhausted or its database is unreachable, and a
       constant-returning endpoint reports that instance as healthy, so the
       load balancer keeps sending it traffic that can only fail.

       `SELECT 1` is the cheapest statement that proves a connection can be
       taken from the pool and a round trip completed. It deliberately does not
       count rows or touch a table: a health check must not be a query whose
       cost grows with the data, or it becomes the thing that takes the service
       down under load. */
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      this.logger.error(
        'Health check failed: database unreachable',
        error instanceof Error ? error.stack : String(error),
      );
      /* 503 and not a 200 with `status: 'degraded'`. Probes are configured to
         read the status code, and a body nobody parses is a check that always
         passes. */
      throw new ServiceUnavailableException('Database unreachable');
    }

    return {
      status: 'ok',
      database: 'up',
      /* Useful on the one question a human asks a health endpoint directly:
         "did this thing restart?" */
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
