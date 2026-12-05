import {
  ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import type { ErrorResponseDto } from '../dto/error-response.dto.js';

/**
 * Prisma error codes this API has an opinion about.
 *
 * ── WHY MAP THEM AT ALL ───────────────────────────────────────────────────
 * A Prisma error that reaches the client untranslated is a 500 with a message
 * naming a table and a constraint. That is both a worse answer (the caller is
 * told the server broke when the request was at fault) and an information
 * leak: constraint names describe the schema to anyone who can POST.
 *
 * Only the codes with a genuine HTTP meaning are listed. Anything else is a
 * 500 on purpose: inventing a 4xx for an error this service has not reasoned
 * about would tell the caller to stop retrying a request that might have
 * succeeded on retry.
 */
const PRISMA_ERROR_MAP: Record<
  string,
  { status: HttpStatus; message: string }
> = {
  /* Unique constraint. The caller sent a value that already exists. The
     message deliberately does not name the column: which constraint fired is
     a detail of this schema, and the operations worth retrying are known from
     the endpoint, not from the index name. */
  P2002: {
    status: HttpStatus.CONFLICT,
    message: 'A record with these details already exists',
  },
  /* "Record to update or delete does not exist". Reached when a row is deleted
     between a read and a write, which is a 404 and not a server fault. */
  P2025: {
    status: HttpStatus.NOT_FOUND,
    message: 'The requested record no longer exists',
  },
  /* Foreign key violation: the caller referenced something that is not there. */
  P2003: {
    status: HttpStatus.BAD_REQUEST,
    message: 'A referenced record does not exist',
  },
  /* Value too long for the column. */
  P2000: {
    status: HttpStatus.BAD_REQUEST,
    message: 'One of the supplied values is too long for its field',
  },
};

/**
 * The one place an exception becomes an HTTP response.
 *
 * `@Catch()` with no argument on purpose: the filter is only useful if nothing
 * escapes it. A filter registered for HttpException alone leaves the default
 * handler to format everything else, which is exactly the class of error whose
 * formatting matters most.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);
  private readonly isProduction: boolean;

  constructor(config: ConfigService) {
    /* Read once at construction. Reading NODE_ENV per request would let a
       change in behaviour depend on the environment mid-process, which is not
       a thing anyone wants to debug. */
    this.isProduction = config.get<string>('NODE_ENV') === 'production';
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const { status, message } = this.describe(exception);

    const body: ErrorResponseDto = {
      statusCode: status,
      message,
      /* The reason phrase straight from Node's table, so it is correct for
         every status without this file keeping its own list. */
      error: STATUS_CODES[status] ?? 'Error',
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    response.status(status).json(body);
  }

  private describe(exception: unknown): {
    status: HttpStatus;
    message: string | string[];
  } {
    /* HttpException first: everything this codebase throws deliberately, plus
       everything the ValidationPipe and the route matcher throw, is one. */
    if (exception instanceof HttpException) {
      const status = exception.getStatus();

      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        /* A deliberate 5xx still means something is wrong here, so it is
           logged like one. */
        this.logger.error(exception.message, exception.stack);
        return { status, message: this.safeServerMessage(exception.message) };
      }

      return { status, message: extractMessage(exception) };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped = PRISMA_ERROR_MAP[exception.code];
      if (mapped) {
        /* Logged at warn, not error: the request was at fault, but a spike in
           these is still worth seeing, because it usually means a client is
           retrying something that will never succeed. */
        this.logger.warn(
          `Prisma ${exception.code} on a request: ${mapped.message}`,
        );
        return { status: mapped.status, message: mapped.message };
      }

      /* An unmapped Prisma error is a bug in this service's queries, not a
         client mistake. The code goes to the log; the client gets nothing
         that describes the schema. */
      this.logger.error(
        `Unmapped Prisma error ${exception.code}: ${exception.message}`,
        exception.stack,
      );
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: this.safeServerMessage('Database request failed'),
      };
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      /* Malformed query arguments. Always a programming error here, never
         something the caller can fix, so it is a 500 and not a 400. Mapping it
         to 400 would make a bug in this service look like the client's fault
         and it would never get fixed. */
      this.logger.error('Invalid Prisma query', exception.stack);
      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: this.safeServerMessage('Database request failed'),
      };
    }

    const detail = exception instanceof Error ? exception : undefined;
    this.logger.error(
      detail?.message ?? 'Non-error thrown',
      detail?.stack ?? String(exception),
    );

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: this.safeServerMessage(detail?.message ?? 'Unexpected error'),
    };
  }

  /**
   * What a 5xx is allowed to say to a client.
   *
   * In production, one fixed sentence. Internal messages carry table names,
   * file paths, connection strings and occasionally the value that broke, and
   * an error response is the cheapest place for an attacker to read them. The
   * detail is not lost: it is already in the log above, with the stack.
   *
   * Outside production the real message is returned, because a developer
   * staring at a generic 500 in a browser devtools panel will go and add a
   * console.log, and that is time spent for nothing.
   */
  private safeServerMessage(message: string): string {
    return this.isProduction ? 'Internal server error' : message;
  }
}

/**
 * Pull the message out of an HttpException's response.
 *
 * `getResponse()` returns a string for `new NotFoundException('text')` and an
 * object for the ValidationPipe, whose `message` is an array of one sentence
 * per failed rule. Both are kept as they are: flattening the array to the
 * first failure would mean a form shows one field error at a time and the user
 * fixes four problems in four round trips.
 */
function extractMessage(exception: HttpException): string | string[] {
  const payload = exception.getResponse();

  if (typeof payload === 'string') {
    return payload;
  }

  if (typeof payload === 'object' && payload !== null && 'message' in payload) {
    const { message } = payload as { message: unknown };

    if (typeof message === 'string') {
      return message;
    }

    if (Array.isArray(message) && message.every((m) => typeof m === 'string')) {
      return message;
    }
  }

  /* Nothing usable in the payload, so fall back to the exception's own
     message, which Nest always sets. */
  return exception.message;
}
