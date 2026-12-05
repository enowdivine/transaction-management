import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TransactionStatus, type Transaction } from '@prisma/client';
import { UTF8_BOM } from '../common/csv.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_CURRENCY } from './domain/currencies.js';
import { generateReference } from './domain/reference.js';
import {
  canTransition,
  explainRefusal,
  type DecisionStatus,
} from './domain/transaction-status.machine.js';
import type { CreateTransactionDto } from './dto/create-transaction.dto.js';
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_SORT,
  SORT_OPTIONS,
  type ListTransactionsQuery,
} from './dto/list-transactions.query.js';
import type { TransactionFiltersQuery } from './dto/transaction-filters.query.js';
import type {
  PaginatedTransactionsDto,
  TransactionResponseDto,
} from './dto/transaction-response.dto.js';
import type { TransactionStatsDto } from './dto/transaction-stats.dto.js';
import { IdempotencyStore } from './idempotency.store.js';
import {
  TRANSACTION_CSV_HEADER,
  toTransactionCsvRow,
} from './transaction-csv.mapper.js';
import { buildTransactionWhere } from './transaction-filters.js';
import {
  toTransactionDetailResponse,
  toTransactionResponse,
  toTransactionStatsResponse,
} from './transaction.mapper.js';

/**
 * The audit timeline, oldest first.
 *
 * ── WHY A SECOND SORT KEY ─────────────────────────────────────────────────
 * `createdAt` is TIMESTAMP(3), so two history rows written in the same
 * millisecond tie, and Postgres is free to return a tie in any order. That is
 * not theoretical: a create followed immediately by a decision, which is what
 * an automated caller or a test does, can land inside one millisecond.
 *
 * `fromStatus NULLS FIRST` breaks it correctly, because the creation row is
 * the only one with a null `fromStatus` and it is the only row that can tie
 * with a decision. The lifecycle caps a transaction at two history rows
 * (PENDING, then one terminal decision), so this is a total order today.
 *
 * If the lifecycle ever grows a third step, this stops being sufficient and
 * the table needs a monotonic sequence column to sort by instead. Leaving the
 * limitation written down beats discovering it from a timeline that reads
 * backwards.
 */
const HISTORY_OLDEST_FIRST: Prisma.TransactionStatusHistoryOrderByWithRelationInput[] =
  [{ createdAt: 'asc' }, { fromStatus: { sort: 'asc', nulls: 'first' } }];

/**
 * How many references to try before giving up.
 *
 * With ~49 bits of entropy per reference, a single collision is already
 * improbable; three in a row against the same table means something is broken
 * (a seeded RNG, a cloned process, a bug in the generator) and the right
 * response is a loud failure rather than a loop that keeps trying.
 */
const MAX_REFERENCE_ATTEMPTS = 3;

/**
 * The most rows one CSV export will produce before it is refused.
 *
 * ── WHY THIS NUMBER ───────────────────────────────────────────────────────
 * 50,000 rows of this shape is roughly 8 MB of CSV, which is a file Excel
 * opens without complaint and a browser downloads in a second or two on a
 * Douala office connection. It is also about two years of a busy queue, so a
 * reviewer meets the limit only when they meant to filter and did not, which
 * is exactly when being told is useful.
 *
 * It is a product decision pretending to be a constant, so it is written down
 * in one place and named in the error message rather than being discovered by
 * a reviewer whose download never finished. The next step, when a real
 * requirement to export more than this appears, is a background job that
 * produces the file and a link to it: that is a different endpoint with a
 * different shape, and inventing it now for a 500-row table would be the
 * wrong order of work.
 */
export const MAX_EXPORT_ROWS = 50_000;

/**
 * Rows per database round trip while streaming.
 *
 * Small enough that peak memory is a batch rather than a file, large enough
 * that the round trips are not what the export spends its time on: 50,000
 * rows is 100 queries, not 50,000. The value is a balance and not a boundary,
 * so nothing in the code depends on it; the tests use far fewer rows than one
 * batch and the walk is also exercised with a batch size of one in the spec.
 */
const EXPORT_BATCH_SIZE = 500;

/**
 * Newest first, with a unique tie-break.
 *
 * Newest first because it is the list endpoint's default and the export has to
 * look like the screen it was taken from. The tie-break is what makes the
 * keyset walk in streamCsvChunks exact; see the argument there.
 */
const EXPORT_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [
  { createdAt: 'desc' },
  { id: 'desc' },
];

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger(TransactionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyStore,
  ) {}

  // ───────────────────────────────────────────────────────────── create ────

  async create(
    dto: CreateTransactionDto,
    idempotencyKey?: string,
  ): Promise<TransactionResponseDto> {
    if (idempotencyKey) {
      const alreadyCreated = this.idempotency.get(idempotencyKey);
      if (alreadyCreated) {
        /* Re-read rather than replay a stored body. See IdempotencyStore for
           why that is a documented limitation and not an oversight. */
        return this.findOne(alreadyCreated);
      }
    }

    const created = await this.insertWithUniqueReference(dto);

    if (idempotencyKey) {
      /* Recorded only after the insert has committed, so a key is never
         associated with a transaction that was rolled back. The cost of that
         ordering is the in-flight duplicate window, named in IdempotencyStore. */
      this.idempotency.remember(idempotencyKey, created.id);
    }

    return toTransactionDetailResponse(created);
  }

  /**
   * Insert the transaction and its first history row, retrying if the
   * generated reference collides.
   *
   * ── WHY RETRY INSTEAD OF TRUSTING THE GENERATOR ───────────────────────
   * The unique index exists precisely because "random enough" is not a
   * guarantee. A generator that produces a duplicate once a year still
   * produces it, and the failure a caller sees would be a bare 409 on a
   * create they did nothing wrong on. The database tells us which case we are
   * in; regenerating and retrying is the only correct response, because the
   * reference is ours to choose and nothing about the request has to change.
   *
   * ── WHY THE HISTORY ROW IS A NESTED WRITE ─────────────────────────────
   * Prisma runs a nested create inside one database transaction, so the
   * transaction and its creation history row commit together or not at all.
   * There is no instant at which a transaction exists with an empty timeline.
   * An explicit `$transaction` block would be identical in effect and longer,
   * which is why this one is nested and the decision path below is not: there,
   * the block has to contain a conditional read as well.
   */
  private async insertWithUniqueReference(dto: CreateTransactionDto) {
    for (let attempt = 1; attempt <= MAX_REFERENCE_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.transaction.create({
          data: {
            reference: generateReference(),
            /* Already a bigint, bounded at the column's maximum by the DTO.
               No conversion here on purpose: the string-or-number parse
               happens once, at the edge, in parseAmountMinor, so there is
               exactly one place that can get it wrong and no `Number()` call
               anywhere on the path from the socket to the column. */
            amountMinor: dto.amountMinor,
            currency: dto.currency ?? DEFAULT_CURRENCY,
            description: dto.description ?? null,
            /* `status` is not set: the schema defaults it to PENDING, so the
               default lives in one place rather than two that can disagree. */
            statusHistory: {
              create: {
                /* Null because there is no previous state. The timeline then
                   starts at creation instead of starting at the first
                   decision, which is what makes "when did this appear and who
                   has touched it since" answerable from one query. */
                fromStatus: null,
                toStatus: TransactionStatus.PENDING,
                reason: 'Transaction created',
              },
            },
          },
          include: { statusHistory: { orderBy: HISTORY_OLDEST_FIRST } },
        });
      } catch (error) {
        if (isReferenceCollision(error) && attempt < MAX_REFERENCE_ATTEMPTS) {
          this.logger.warn(
            `Reference collision on attempt ${attempt}, regenerating. If this appears more than once, check the reference generator.`,
          );
          continue;
        }
        throw error;
      }
    }

    /* Unreachable unless the generator is broken, and worth saying so rather
       than silently returning something. */
    throw new InternalServerErrorException(
      `Could not allocate a unique reference after ${MAX_REFERENCE_ATTEMPTS} attempts`,
    );
  }

  // ─────────────────────────────────────────────────────────────── reads ────

  async list(query: ListTransactionsQuery): Promise<PaginatedTransactionsDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    /* Shared with the stats endpoint, so a page and its summary always
       describe the same set of rows. See buildTransactionWhere. */
    const where = buildTransactionWhere(query);

    /* ── ONE SNAPSHOT FOR BOTH QUERIES, WHICH TAKES REPEATABLE READ ────────
       The count and the page have to agree: if an insert commits between the
       two, `total` describes a table the returned rows did not come from,
       which shows up as a dashboard whose last page is empty.

       Putting both in one transaction is NOT enough on its own. Under READ
       COMMITTED, the default, every statement takes a fresh snapshot, so the
       COUNT would still see the insert the SELECT missed. REPEATABLE READ is
       the level at which a transaction keeps one snapshot for its whole
       life, so it is asked for by name here.

       It costs nothing in this shape. Postgres only raises serialization
       failures at this level for transactions that WRITE a row somebody else
       changed; this one only reads, so there is nothing to retry. */
    const [rows, total] = await this.prisma.$transaction(
      [
        this.prisma.transaction.findMany({
          where,
          /* ── WHY EVERY SORT ENDS IN `id` ────────────────────────────────
             OFFSET pagination is only correct over a total order. Amounts
             tie constantly and timestamps tie whenever two rows share a
             millisecond, and Postgres is free to return tied rows in a
             different order on each query. Without a unique last key the
             same row can appear on page 2 and again on page 3 while another
             is never shown at all. The primary key makes the order total. */
          orderBy: [SORT_OPTIONS[query.sort ?? DEFAULT_SORT], { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.transaction.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      /* List rows carry no history. See TransactionResponseDto.statusHistory. */
      data: rows.map(toTransactionResponse),
      meta: {
        page,
        pageSize,
        total,
        /* Zero, not one, when nothing matches. "Page 1 of 1" over an empty
           table is a lie the UI then has to special-case anyway. */
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async findOne(id: string): Promise<TransactionResponseDto> {
    const row = await this.prisma.transaction.findUnique({
      where: { id },
      include: { statusHistory: { orderBy: HISTORY_OLDEST_FIRST } },
    });

    if (!row) {
      throw new NotFoundException(`Transaction ${id} was not found`);
    }

    return toTransactionDetailResponse(row);
  }

  /**
   * The dashboard header summary, in ONE query.
   *
   * ═══════════════════════════════════════════════════════════════════════
   *  WHY ONE GROUPED QUERY, AND WHY THE PENDING VALUE IS PER CURRENCY
   * ═══════════════════════════════════════════════════════════════════════
   *
   * ── THE QUERY ─────────────────────────────────────────────────────────
   * `GROUP BY status, currency` with a count, a sum and a minimum gives every
   * figure the endpoint returns. The obvious implementation is three round
   * trips, a `groupBy` on status, a `groupBy` on currency filtered to pending,
   * and an `aggregate` for the oldest timestamp, and it is three times the
   * latency for data that is already in one grouping. It is also three
   * separate reads, so under concurrent writes the counts and the pending
   * value can describe different states of the table: a status strip that does
   * not add up. One statement cannot disagree with itself.
   *
   * The result set is at most one row per (status, currency) pair, which the
   * enum and the currency allow-list bound at 15 rows, so the folding in the
   * mapper is a loop over a handful of rows and not aggregation moved into
   * JavaScript.
   *
   * ── WHY NOT $queryRaw ─────────────────────────────────────────────────
   * A single hand-written statement with FILTER clauses could produce the
   * final shape without the fold. It would also lose the generated types, so a
   * renamed column would compile and fail in production, and every row would
   * come back needing manual casting from the driver's text output, which is
   * precisely where a BigInt silently becomes a number. `groupBy` is already
   * one statement; raw SQL would buy nothing here and cost the type safety
   * this codebase relies on elsewhere.
   *
   * ── WHY THIS HONOURS THE LIST FILTERS ─────────────────────────────────
   * The strip sits above a filtered table. If stats were always global, a
   * reviewer who searches for one merchant sees twelve rows under a header
   * claiming 480 approved, and the only safe reading of the header is to
   * ignore it. Describing the filtered set makes the two agree, and the
   * where-clause builder is shared with `list` so they cannot drift apart.
   * Unfiltered is then the default anyway, because a request with no
   * parameters builds an empty WHERE.
   *
   * The one consequence worth naming: `?status=APPROVED` returns a response
   * whose pending figures are empty, because no pending row is in the filtered
   * set. That is the honest answer to the question asked, not a bug.
   */
  async stats(filters: TransactionFiltersQuery): Promise<TransactionStatsDto> {
    const groups = await this.prisma.transaction.groupBy({
      by: ['status', 'currency'],
      where: buildTransactionWhere(filters),
      _count: { _all: true },
      /* Summed by Postgres as NUMERIC and handed back as a BigInt, so the
         total is exact even when it exceeds what one row could hold. */
      _sum: { amountMinor: true },
      _min: { createdAt: true },
      /* Ordering is the database's job. Currency-ascending within a status is
         what the response promises, and `groupBy` can only order by the
         grouped columns, which these are. */
      orderBy: [{ status: 'asc' }, { currency: 'asc' }],
    });

    return toTransactionStatsResponse(groups);
  }

  // ────────────────────────────────────────────────────────────── export ────

  /**
   * The filtered queue as CSV, as a stream of chunks plus the count.
   *
   * ═══════════════════════════════════════════════════════════════════════
   *  DECISION 1: STREAM, AND REFUSE RATHER THAN TRUNCATE
   * ═══════════════════════════════════════════════════════════════════════
   *
   * ── WHY NOT BUILD THE STRING AND RETURN IT ────────────────────────────
   * Because the endpoint has no upper bound. `GET /export` with no filters is
   * "the whole table", and the whole table is 500 rows today and is whatever
   * it is in two years. A buffered implementation holds the entire file in
   * memory, twice (the string and its UTF-8 encoding), per concurrent
   * request, and the failure mode when it does not fit is an out-of-memory
   * kill of the process serving every other reviewer, not a slow download.
   * It also means the first byte reaches the client only after the last row
   * is formatted, so a large export looks like a hang.
   *
   * ── WHAT IS STREAMED, AND WHAT THAT BOUNDS ────────────────────────────
   * Rows are read in batches of EXPORT_BATCH_SIZE and each batch is yielded
   * as one chunk, so peak memory is one batch of rows plus one batch of text
   * regardless of the export's size. The controller writes each chunk and
   * waits for it to flush, so a slow client slows the reads instead of
   * filling this process's heap with rows it has not managed to send.
   *
   * ── WHY THERE IS STILL A HARD CAP ─────────────────────────────────────
   * Streaming removes the memory bound, not the time bound: an unbounded
   * export still holds a connection and a database cursor for as long as it
   * takes, and a reviewer who meant to filter and did not would never be
   * told that the file they are waiting for is a million rows. The cap is
   * MAX_EXPORT_ROWS, it is checked BEFORE anything is written, and exceeding
   * it is a 400 naming the count and the cap.
   *
   * Refusing is the only honest option at the limit. Truncating at
   * MAX_EXPORT_ROWS would produce a file that looks complete, and a
   * reconciliation performed against a silently truncated extract reaches the
   * wrong conclusion and has no way to notice. Narrowing the filter, or
   * exporting per status, is a thing the reviewer can actually do.
   *
   * ── WHY THE COUNT IS RETURNED TO THE CALLER ───────────────────────────
   * It is already known from the cap check, and it is the only cheap way a
   * client can tell a complete download from one that died mid-stream: a
   * truncated CSV is still valid CSV. The controller sends it as a header, so
   * a reviewer or a script can compare it against the lines actually parsed.
   *
   * ═══════════════════════════════════════════════════════════════════════
   *  DECISION 2: THE SAME ROWS THE LIST ENDPOINT WOULD SHOW
   * ═══════════════════════════════════════════════════════════════════════
   *
   * The WHERE clause comes from buildTransactionWhere, exactly as `list` and
   * `stats` do. That is the point of the shared builder: an export that
   * disagrees with the screen it was taken from is worse than no export,
   * because the disagreement is invisible until someone counts. Pagination is
   * deliberately NOT honoured here, and `page` and `pageSize` are rejected by
   * the query DTO rather than ignored, because the export is the whole
   * filtered set by definition and a caller who sent `page=2` believes it
   * received the second page.
   */
  async exportCsv(
    filters: TransactionFiltersQuery,
    /* ── WHY THE BATCH SIZE IS A PARAMETER ────────────────────────────────
       The keyset walk below is only exercised when the export crosses a batch
       boundary, and no sane test creates 501 rows to cross one. Without this
       seam the batching, which is the part most likely to skip or duplicate a
       row, would be the one part of the export nothing covers. It is not a
       request parameter: the controller never passes it, so a caller cannot
       choose it. */
    batchSize = EXPORT_BATCH_SIZE,
  ): Promise<{
    rowCount: number;
    chunks: AsyncIterable<string>;
  }> {
    const where = buildTransactionWhere(filters);

    /* Counted first and separately from the reads, which means the count can
       be stale by the time the last batch is read: a row created meanwhile is
       not in the file. That is correct rather than merely acceptable. The
       export is "the queue as it was when you asked", the keyset walk below
       makes that set stable, and the alternative, holding one REPEATABLE READ
       transaction open across the whole download, would pin a database
       connection to the speed of the client's network. */
    const rowCount = await this.prisma.transaction.count({ where });

    if (rowCount > MAX_EXPORT_ROWS) {
      /* Thrown here, before a single byte, because HTTP has no way to change
         its mind: once the 200 and the CSV headers are on the wire, the only
         remaining way to report a problem is to drop the connection. */
      throw new BadRequestException(
        `This export would contain ${rowCount} rows, and the limit is ${MAX_EXPORT_ROWS}. Narrow the filter, for example by status, and export again.`,
      );
    }

    return { rowCount, chunks: this.streamCsvChunks(where, batchSize) };
  }

  /**
   * The batches, walked by keyset rather than by OFFSET.
   *
   * ── WHY NOT skip/take, WHICH IS WHAT `list` USES ──────────────────────
   * Because this walk is spread over many queries while the table keeps
   * being written to. With OFFSET, one INSERT between batch 3 and batch 4
   * shifts every later row by one position, so a row is silently skipped
   * (`newest first`, an insert at the top pushes one row across the batch
   * boundary) or emitted twice. Both are corruption of a reconciliation file
   * and neither is visible in it.
   *
   * A keyset walk asks for "the rows after this one in the sort order", so
   * concurrent inserts cannot shift it. Ordering newest-first additionally
   * means a row created DURING the export sorts above the first batch and is
   * simply not in the file, which is the behaviour the count above describes.
   *
   * ── WHY THE TIE-BREAK ON id IS REQUIRED, NOT DEFENSIVE ────────────────
   * `createdAt` is TIMESTAMP(3) and the seed and the API both create rows in
   * tight loops, so ties within a millisecond are ordinary. Keyed on
   * `createdAt` alone, a tie straddling a batch boundary either repeats or
   * drops the tied rows. `id` is unique and totally ordered in Postgres, so
   * (createdAt, id) is a total order and the walk is exact. This is the same
   * problem, and the same fix, as the history ordering at the top of this
   * file.
   */
  private async *streamCsvChunks(
    where: Prisma.TransactionWhereInput,
    batchSize: number,
  ): AsyncGenerator<string> {
    /* The BOM leads the file, before the header row. See UTF8_BOM. */
    yield UTF8_BOM + TRANSACTION_CSV_HEADER;

    let after: { createdAt: Date; id: string } | null = null;

    for (;;) {
      /* Annotated rather than inferred: inside a generator, the inferred type
         of a `findMany` whose arguments depend on the previous iteration is
         circular as far as the compiler is concerned. */
      const batch: Transaction[] = await this.prisma.transaction.findMany({
        /* ANDed rather than merged. The filter clause may already contain an
           `OR` (the search matches reference or description) and so does the
           keyset clause, and two `OR` keys in one object would overwrite each
           other: the export would then silently ignore the search term. */
        where: after === null ? where : { AND: [where, keysetAfter(after)] },
        orderBy: EXPORT_ORDER,
        take: batchSize,
      });

      if (batch.length === 0) {
        return;
      }

      /* Joined into one chunk per batch rather than yielded per row: a write
         per row is a syscall per row for 150 bytes, and the point of the
         batch is that it is the unit of memory this holds. */
      yield batch.map(toTransactionCsvRow).join('');

      /* A short batch is the last one. Saves a final query that is certain to
         return nothing, on every export. */
      if (batch.length < batchSize) {
        return;
      }

      const last = batch[batch.length - 1];
      after = { createdAt: last.createdAt, id: last.id };
    }
  }

  // ─────────────────────────────────────────────────────────── decisions ────

  approve(id: string, reason?: string): Promise<TransactionResponseDto> {
    return this.decide(id, TransactionStatus.APPROVED, reason);
  }

  reject(id: string, reason?: string): Promise<TransactionResponseDto> {
    return this.decide(id, TransactionStatus.REJECTED, reason);
  }

  /**
   * Move a PENDING transaction to a terminal state, exactly once.
   *
   * ═══════════════════════════════════════════════════════════════════════
   *  THE CONCURRENCY ARGUMENT. This is the part that matters.
   * ═══════════════════════════════════════════════════════════════════════
   *
   * ── WHAT THE OBVIOUS VERSION GETS WRONG ───────────────────────────────
   * The natural shape is read, check, write:
   *
   *     const txn = await prisma.transaction.findUnique({ where: { id } });
   *     if (!txn) throw new NotFoundException();
   *     if (txn.status !== 'PENDING') throw new ConflictException();
   *     await prisma.transaction.update({ where: { id }, data: { status } });
   *
   * Between the read and the write there is a window, and it is not small: it
   * contains a network round trip and whatever else the event loop is doing.
   * Two reviewers double-clicking Approve, or one client retrying a request it
   * believes timed out, put two requests in that window at once. Both read
   * PENDING. Both pass the check. Both write. The transaction is approved
   * twice, two history rows claim to be the decision, and if approval triggers
   * a disbursement the money leaves twice.
   *
   * Wrapping that in a database transaction does not fix it. Under READ
   * COMMITTED, which is Postgres's default and what this service runs on, each
   * transaction's SELECT sees the state as of its own statement, so both still
   * read PENDING. Under REPEATABLE READ both still read PENDING from their
   * snapshots, and the second UPDATE aborts with a serialization failure,
   * which is a 500 unless every caller is written to retry. Isolation alone
   * either does not help or turns a logic error into an error handling
   * problem.
   *
   * ── WHAT THIS VERSION DOES ────────────────────────────────────────────
   * The guard moves into the WHERE clause. `updateMany` with
   * `{ id, status: PENDING }` compiles to:
   *
   *     UPDATE transactions SET status = $1
   *      WHERE id = $2 AND status = 'PENDING';
   *
   * One statement. Postgres takes a row-level lock to update, so two
   * concurrent copies of this statement are serialised by the database: the
   * second blocks until the first commits, then RE-EVALUATES its WHERE
   * against the committed row (this is exactly what READ COMMITTED does to a
   * blocked UPDATE), sees APPROVED rather than PENDING, matches nothing and
   * reports `count === 0`. Exactly one caller sees `count === 1`. There is no
   * window, because there is no gap between the check and the write: they are
   * the same statement, and the database is the arbiter rather than this
   * process.
   *
   * ── THE ALTERNATIVES, AND WHY NOT THEM ────────────────────────────────
   * `SELECT ... FOR UPDATE` then check then update is equally correct: the
   * SELECT takes the row lock, so the second caller waits and then reads the
   * committed status. It costs an extra round trip and it only works if every
   * future write path remembers the FOR UPDATE, which is a convention rather
   * than a constraint. A Postgres advisory lock keyed on the transaction id
   * also works and is the right tool when the thing to serialise is not a
   * single row (a batch, or a cross-table invariant), but here it adds a lock
   * namespace to manage for no extra safety. A version column with optimistic
   * locking is the same idea as this WHERE clause with more bookkeeping.
   *
   * The conditional update is the smallest construct that is correct, needs no
   * isolation-level change, no retry loop and no second round trip, and stays
   * correct if a second service starts issuing decisions tomorrow.
   *
   * ── WHY THE STATE MACHINE IS STILL CONSULTED ──────────────────────────
   * Because `count === 0` is not a diagnosis. It says the row did not match;
   * it does not say whether the row is missing or already decided, and those
   * are a 404 and a 409 to the caller. The re-read inside the same transaction
   * tells them apart, and the state machine turns the answer into a sentence a
   * human can act on ("Transaction is already approved") instead of "update
   * matched 0 rows".
   *
   * So the two serve different purposes and neither replaces the other. The
   * machine is the readable, testable, exhaustively enumerable statement of
   * the lifecycle, and it is what the API and the UI explain themselves with.
   * The WHERE clause is the enforcement, and it holds under concurrency, which
   * no in-process check can. Dropping the machine leaves unexplainable errors;
   * dropping the WHERE clause leaves a race.
   */
  private async decide(
    id: string,
    next: DecisionStatus,
    reason?: string,
  ): Promise<TransactionResponseDto> {
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.transaction.updateMany({
        /* The guard IS the where clause. `status: PENDING` is the check, and
           it is evaluated by Postgres while holding the row lock. */
        where: { id, status: TransactionStatus.PENDING },
        data: { status: next },
      });

      if (updated.count === 0) {
        /* Nothing matched. Two reasons, and the caller needs to be told which:
           the transaction does not exist, or somebody else decided it first.
           The re-read happens inside the same transaction, so it cannot be
           confused by a third request arriving meanwhile. */
        const current = await tx.transaction.findUnique({
          where: { id },
          select: { status: true },
        });

        if (!current) {
          throw new NotFoundException(`Transaction ${id} was not found`);
        }

        if (canTransition(current.status, next)) {
          /* The lifecycle says this move is legal, yet the conditional update
             matched nothing. That means the WHERE clause above and the state
             machine disagree, which can only happen if a new non-terminal
             state was added to the machine without widening this guard. Fail
             loudly: a quiet 409 here would look like an ordinary double-click
             and the real bug would never be found. */
          throw new InternalServerErrorException(
            `Lifecycle allows ${current.status} to ${next} but the conditional update matched no row. The decision guard needs updating.`,
          );
        }

        throw new ConflictException(explainRefusal(current.status, next));
      }

      /* `fromStatus` is known without a read: the update only matched because
         the row was PENDING. */
      await tx.transactionStatusHistory.create({
        data: {
          transactionId: id,
          fromStatus: TransactionStatus.PENDING,
          toStatus: next,
          reason: reason ?? null,
        },
      });

      /* Same transaction as the status change, always. A status with no row
         explaining it is an unauditable approval, and that is the failure the
         history table exists to prevent. Any throw above rolls the UPDATE back
         with it, so the pair is all-or-nothing.

         `findUniqueOrThrow` rather than reusing `findOne`: the read has to be
         on `tx`, because the new status and the new history row are not
         visible outside this transaction until it commits. */
      return tx.transaction.findUniqueOrThrow({
        where: { id },
        include: { statusHistory: { orderBy: HISTORY_OLDEST_FIRST } },
      });
    });

    return toTransactionDetailResponse(row);
  }
}

/**
 * "Strictly after this row in (createdAt DESC, id DESC) order", as SQL sees it.
 *
 * The two-branch form is the standard keyset comparison: either the timestamp
 * is already past the cursor's, or it ties and the id breaks the tie. Written
 * out rather than using Prisma's `cursor` option because the explicit clause
 * is the thing a reviewer can check against the ORDER BY, and because it keeps
 * the comparison visible when a future sort option changes the order.
 *
 * Both indexes on the table lead with `createdAt DESC`, so the first branch is
 * an index range scan; the tie-break touches the handful of rows sharing a
 * millisecond.
 */
function keysetAfter(after: {
  createdAt: Date;
  id: string;
}): Prisma.TransactionWhereInput {
  return {
    OR: [
      { createdAt: { lt: after.createdAt } },
      { createdAt: after.createdAt, id: { lt: after.id } },
    ],
  };
}

/** The unique index on `transactions.reference`, as the init migration names it. */
const REFERENCE_UNIQUE_INDEX = 'transactions_reference_key';

/**
 * Was this a collision on the generated reference, as opposed to any other
 * unique violation?
 *
 * Checked by constraint rather than by error code alone. P2002 means "some
 * unique constraint", and retrying with a fresh reference is only the right
 * answer for the reference. A P2002 on anything else is a different bug and
 * must surface, not be swallowed by the retry loop.
 *
 * ── WHY IT READS TWO SHAPES ───────────────────────────────────────────────
 * Where Prisma reports the violated constraint depends on how it talks to
 * the database. Through a driver adapter, which is the only mode Prisma 7
 * has and what this service runs on, the detail is the driver's own error
 * under `meta.driverAdapterError.cause.constraint`, as an index name or a
 * field list. The older engine put a field list in `meta.target`. Reading
 * only `meta.target` compiles, passes every test that mocks the error, and
 * never matches in production, so the retry would be dead code. The test for
 * this forces a real collision against Postgres for that reason.
 */
function isReferenceCollision(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }

  /* If neither shape is present there is no way to know which constraint
     fired, and retrying blind could loop on an error a new reference cannot
     fix, so the error is allowed through. */
  const violated = violatedConstraintNames(error.meta);
  return (
    violated.includes('reference') || violated.includes(REFERENCE_UNIQUE_INDEX)
  );
}

/** Every field or index name a P2002's metadata blames, from either shape. */
function violatedConstraintNames(meta: unknown): string[] {
  if (!isRecord(meta)) {
    return [];
  }

  const names: unknown[] = [];

  if (Array.isArray(meta.target)) {
    names.push(...(meta.target as unknown[]));
  }

  const adapterError = meta.driverAdapterError;
  const cause = isRecord(adapterError) ? adapterError.cause : undefined;
  const constraint = isRecord(cause) ? cause.constraint : undefined;
  if (isRecord(constraint)) {
    if (Array.isArray(constraint.fields)) {
      names.push(...(constraint.fields as unknown[]));
    }
    names.push(constraint.index);
  }

  return names.filter((name): name is string => typeof name === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
