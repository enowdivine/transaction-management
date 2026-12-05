import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { transactionExportFilename } from './transaction-csv.mapper.js';
import { CreateTransactionDto } from './dto/create-transaction.dto.js';
import { DecideTransactionDto } from './dto/decide-transaction.dto.js';
import { ListTransactionsQuery } from './dto/list-transactions.query.js';
import { TransactionFiltersQuery } from './dto/transaction-filters.query.js';
import {
  PaginatedTransactionsDto,
  TransactionResponseDto,
} from './dto/transaction-response.dto.js';
import { TransactionStatsDto } from './dto/transaction-stats.dto.js';
import { TransactionsService } from './transactions.service.js';

/** An idempotency key is a token, not a payload. Bounded so it cannot be one. */
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/* ── THE STATUS-CODE BOUNDARIES, STATED ONCE FOR EVERY ROUTE ───────────────
   They are deliberately identical on all four, so a client needs one error
   handler rather than one per endpoint:

     400  The request could not be understood. A malformed id (ParseUUIDPipe),
          a field that failed validation, an unknown field (the global pipe's
          `forbidNonWhitelisted`), or an oversized Idempotency-Key. Checked
          before anything is read, so a bad body on an unknown id is a 400 and
          not a 404: there is no point looking up a row for a request that
          cannot be honoured whatever the answer is.
     404  The id is well-formed and no such transaction exists. Both the read
          and the two decisions answer this, and `decide` goes out of its way
          to tell it apart from a 409 rather than returning one for both.
     409  The transaction exists and the lifecycle refuses the move. Only the
          decision routes can produce it, because only they change state.
     503  The database did not answer. Health only; see HealthController.

   Every one of them is rendered by AllExceptionsFilter in the single shape
   ErrorResponseDto describes. */

@ApiTags('transactions')
@Controller('transactions')
export class TransactionsController {
  /* The only route here that writes its own response is the CSV export, and a
     failure that arrives after the headers have gone out cannot be reported to
     the client at all. This logger is the one place it is recorded. */
  private readonly logger = new Logger(TransactionsController.name);

  constructor(private readonly transactions: TransactionsService) {}

  @Post()
  @ApiOperation({
    summary: 'Create a transaction',
    description:
      'The transaction starts PENDING and its reference is generated server-side. Send an Idempotency-Key header to make a retry safe.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Optional. A repeat create with the same key returns the transaction the first call created instead of creating a second one.',
  })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  create(
    @Body() dto: CreateTransactionDto,
    /* Read as a header rather than a body field: idempotency is a property of
       the HTTP request, not of the transaction, and keeping it out of the body
       means `forbidNonWhitelisted` can stay strict about what a transaction is. */
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<TransactionResponseDto> {
    return this.transactions.create(dto, parseIdempotencyKey(idempotencyKey));
  }

  @Get()
  @ApiOperation({
    summary: 'List transactions',
    description:
      'Paginated, newest first by default. `search` matches the reference or the description, case-insensitively. A list row carries every field of a transaction EXCEPT `statusHistory`, which is omitted deliberately and documented on the response DTO: a page of 100 timelines is several times the payload the dashboard renders. Fetch one transaction to read its timeline.',
  })
  @ApiOkResponse({ type: PaginatedTransactionsDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  list(
    @Query() query: ListTransactionsQuery,
  ): Promise<PaginatedTransactionsDto> {
    return this.transactions.list(query);
  }

  /* ── WHY THIS IS DECLARED ABOVE `GET :id` AND NOT BELOW IT ──────────────
     Nest matches routes in declaration order, so `:id` declared first would
     capture "stats" as an id. The ParseUUIDPipe would then reject it with a
     400 complaining that the id is not a UUID, which is a confusing failure
     for a path that looks correct and a real one: it is the standard way a
     literal sub-path gets shadowed. Keeping the literal above the parameter
     is the fix, and the end-to-end suite asserts the route really resolves
     rather than trusting this comment. */

  @Get('stats')
  @ApiOperation({
    summary: 'Summary counts and pending value for the dashboard header',
    description:
      'Accepts the same `search` and `status` filters as the list endpoint, so the header can describe the filtered set. Pending value is grouped by currency and never summed across currencies.',
  })
  @ApiOkResponse({ type: TransactionStatsDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  stats(@Query() query: TransactionFiltersQuery): Promise<TransactionStatsDto> {
    return this.transactions.stats(query);
  }

  /* ── ALSO ABOVE `GET :id`, FOR THE REASON STATED ON `stats` ─────────────
     This is the second literal sub-path on this controller, so it is the
     second chance to be shadowed by `:id`. The end-to-end suite asserts that
     /transactions/export answers 200 rather than the 400 a ParseUUIDPipe
     would produce from the word "export". */

  @Get('export')
  @ApiOperation({
    summary: 'Export the filtered queue as CSV',
    description:
      'Accepts the same `search` and `status` filters as the list and stats endpoints and exports the WHOLE filtered set, newest first. Pagination does not apply, so `page`, `pageSize` and `sort` are rejected rather than ignored. The response is streamed, and an export above the row limit is a 400 rather than a truncated file. `X-Transaction-Count` carries the number of data rows the file should contain.',
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({
    description:
      'UTF-8 CSV with a byte-order mark and CRLF line endings, per RFC 4180.',
    schema: { type: 'string' },
  })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'A filter failed validation, a pagination parameter was sent, or the filtered set is larger than the export limit.',
  })
  async exportCsv(
    @Query() query: TransactionFiltersQuery,
    /* ── WHY @Res() AND NOT A RETURNED STRING OR A StreamableFile ─────────
       Returning a string would mean building the whole file in memory, which
       is the thing the service's streaming exists to avoid. A StreamableFile
       wants a Readable, so it would mean wrapping the async generator in a
       stream adapter to get back exactly the write-and-await loop below.
       Taking the response directly is the smallest correct version, and the
       cost is that this handler is responsible for its own status code and
       for the post-headers failure case, both of which it handles below. */
    @Res() response: Response,
  ): Promise<void> {
    /* Awaited BEFORE any header is set, because this is where the row-limit
       400 comes from and a 400 is only possible while the response is still
       untouched. */
    const { rowCount, chunks } = await this.transactions.exportCsv(query);

    /* `charset=utf-8` is correct and is not what makes Excel read the file
       correctly: the browser saves it to disk and Excel then sees bytes with
       no header at all. The BOM in the body is the part that matters. See
       UTF8_BOM in common/csv.ts. */
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${transactionExportFilename(query, new Date())}"`,
    );
    /* The expected number of DATA rows, so a client can tell a complete file
       from one that was cut off: a truncated CSV is still valid CSV. */
    response.setHeader('X-Transaction-Count', String(rowCount));
    /* A filtered extract of financial records, named after the filter, is
       exactly what a shared proxy cache must not keep a copy of. */
    response.setHeader('Cache-Control', 'no-store');

    try {
      for await (const chunk of chunks) {
        await writeAndFlush(response, chunk);
      }
    } catch (error) {
      if (!response.headersSent) {
        /* Nothing is on the wire yet, so the normal path can still answer
           properly: rethrowing hands this to AllExceptionsFilter and the
           caller gets the API's error envelope rather than an empty 200. */
        throw error;
      }

      /* ── WHY THE CONNECTION IS DESTROYED AND NOT ENDED ─────────────────
         The status line said 200 and some rows are already in the client's
         buffer, so there is no way left to say "this file is incomplete"
         except to break the transfer. Ending cleanly would hand a reviewer a
         file that opens, looks ordinary, and is missing rows, and a
         reconciliation run against it would be wrong with no sign of why.
         Destroying makes curl report an error and a browser mark the download
         as failed, which is the truth. */
      this.logger.error(
        `CSV export failed after ${rowCount} rows were promised and the response had started. The client's download was aborted deliberately.`,
        error instanceof Error ? error.stack : String(error),
      );
      response.destroy(
        error instanceof Error ? error : new Error('Export failed'),
      );
      return;
    }

    response.end();
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one transaction with its full status history',
    description:
      'The same shape as a list row plus `statusHistory`, oldest entry first. The two decision endpoints return this shape too, so a client has one transaction type and one optional field rather than three response models.',
  })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: 'The id is not a UUID.',
  })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findOne(
    /* ── WHY VALIDATE THE ID SHAPE BEFORE THE QUERY ───────────────────────
       The column is `uuid`, so Postgres rejects a malformed value with a
       syntax error, which Prisma raises as an unknown request error and this
       service would report as a 500. It is not a server fault: the caller sent
       nonsense, and 400 is the honest answer. Checking here also keeps garbage
       from reaching the database at all, which matters on an endpoint anyone
       can call.

       No version constraint. Ids come from `@default(uuid())`, which is v4
       today, but pinning the pipe to v4 would reject rows created by a future
       default or by an import, and this parameter's job is to reject
       nonsense, not to police the id's provenance. */
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TransactionResponseDto> {
    return this.transactions.findOne(id);
  }

  /* ── WHY PATCH AND NOT POST ON A SUB-RESOURCE ───────────────────────────
     The call changes one field of an existing transaction, which is what PATCH
     describes. The named sub-path, rather than a general `PATCH /:id` taking
     `{ status }`, is deliberate: an endpoint that accepts an arbitrary status
     invites "set it back to PENDING", and the lifecycle says that is not a
     thing. The URL enumerates the decisions the business actually makes, so
     the route table itself documents the lifecycle. */

  @Patch(':id/approve')
  @ApiOperation({ summary: 'Approve a pending transaction' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'The transaction is no longer pending.',
  })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideTransactionDto,
  ): Promise<TransactionResponseDto> {
    return this.transactions.approve(id, dto.reason);
  }

  @Patch(':id/reject')
  @ApiOperation({ summary: 'Reject a pending transaction' })
  @ApiOkResponse({ type: TransactionResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'The transaction is no longer pending.',
  })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideTransactionDto,
  ): Promise<TransactionResponseDto> {
    return this.transactions.reject(id, dto.reason);
  }
}

/**
 * Write one chunk and wait for it to leave.
 *
 * ── WHY AWAIT EACH WRITE INSTEAD OF FIRING THEM ALL ───────────────────────
 * `response.write` returns false when the socket's buffer is full, and code
 * that ignores that return value keeps queueing chunks in this process's
 * memory for as long as the client is slower than the database. The effect is
 * that a reviewer on a bad connection makes the server buffer the entire
 * export, which is precisely what streaming was supposed to prevent: the
 * memory moves from a string to the socket's write queue and nothing is
 * gained.
 *
 * The callback form is the whole fix. Node invokes it once the chunk has been
 * flushed, so awaiting it applies backpressure all the way back to the
 * database reads, and it is also the only way to learn that the write failed,
 * which is what happens when a reviewer closes the tab mid-download. That
 * arrives here as a rejection rather than as an unhandled 'error' event.
 */
function writeAndFlush(response: Response, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    response.write(chunk, 'utf-8', (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

/**
 * Turn the raw header into either a usable key or nothing.
 *
 * A header is text from the network, so it gets the same treatment as a body
 * field. An empty or whitespace-only key is treated as absent rather than
 * rejected, because `Idempotency-Key: ` is a client that built the header
 * without a value and the create itself is still valid. An oversized key is
 * rejected, because it is either a bug or an attempt to use the store as
 * memory, and silently truncating it would make two different keys collide.
 */
function parseIdempotencyKey(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }

  const key = raw.trim();
  if (key.length === 0) {
    return undefined;
  }

  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new BadRequestException(
      `Idempotency-Key must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`,
    );
  }

  return key;
}
