import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { TransactionStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { UTF8_BOM } from '../common/csv.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAX_AMOUNT_MINOR } from './domain/minor-units.js';
import type { CreateTransactionDto } from './dto/create-transaction.dto.js';
import { IdempotencyStore } from './idempotency.store.js';
import { TRANSACTION_CSV_HEADER } from './transaction-csv.mapper.js';
import {
  MAX_EXPORT_ROWS,
  TransactionsService,
} from './transactions.service.js';

/**
 * References the next calls to `generateReference` must return, oldest first.
 * Empty in every test but the collision ones, where the real generator would
 * need about 10^14 attempts to produce a duplicate on its own.
 */
const forcedReferences = vi.hoisted(() => [] as string[]);

vi.mock('./domain/reference.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./domain/reference.js')>();
  return {
    ...actual,
    generateReference: () =>
      forcedReferences.shift() ?? actual.generateReference(),
  };
});

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THESE TESTS RUN AGAINST THE REAL POSTGRES ON localhost:5433.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ── WHY NOT A MOCKED PRISMA ───────────────────────────────────────────────
 * The claim this service makes is that two concurrent decisions on the same
 * pending transaction produce exactly one approval, and that claim is a
 * property of Postgres row locking under READ COMMITTED. A mock cannot have
 * that property. A mocked `updateMany` returns whatever the test told it to,
 * so a test built on one asserts that the code calls the functions the test
 * expects: it would pass just as happily against the broken read-then-write
 * version, because that version also calls `update` once per request.
 *
 * So the concurrency test below talks to a real database, and it is the only
 * version of that test that proves anything. The cost is that `npm test`
 * needs docker up, which for a service whose central guarantee is a database
 * guarantee is the correct trade.
 *
 * ── DATA HYGIENE ──────────────────────────────────────────────────────────
 * Nothing here reads seeded rows. Every test creates what it needs, tags it
 * with a run-unique marker, and the ids are deleted afterwards (history goes
 * with them by ON DELETE CASCADE). That is what lets the suite run against a
 * developer's populated database without touching it, and lets two of these
 * files run at once without fighting over `count()`.
 */

/** Unique per process, so a parallel run cannot see this one's rows. */
const RUN_TAG = `test-${randomUUID()}`;

describe('TransactionsService (against a real database)', () => {
  let moduleRef: TestingModule;
  let service: TransactionsService;
  let prisma: PrismaService;

  /* Ids to clean up. Collected rather than "delete everything tagged", so a
     test that creates a row through an unexpected path still gets cleaned. */
  const createdIds = new Set<string>();

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      /* The real module graph, not a hand-wired instance. The service's
         dependencies are what production injects, so a provider added to
         TransactionsModule and forgotten here fails loudly. */
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
      providers: [TransactionsService, IdempotencyStore],
    }).compile();

    /* `init()` runs onModuleInit, which is what connects Prisma. Without it
       the first query would connect lazily and the test would still pass,
       hiding a broken lifecycle hook. */
    await moduleRef.init();

    service = moduleRef.get(TransactionsService);
    prisma = moduleRef.get(PrismaService);
  });

  afterEach(async () => {
    if (createdIds.size === 0) {
      return;
    }
    await prisma.transaction.deleteMany({
      where: { id: { in: [...createdIds] } },
    });
    createdIds.clear();
  });

  afterAll(async () => {
    /* `close()` runs onModuleDestroy and therefore $disconnect. Skipping it
       leaves the pool open and vitest hangs on an unfinished handle. */
    await moduleRef.close();
  });

  /** Create a transaction and register it for cleanup. */
  async function createPending(
    overrides: Partial<CreateTransactionDto> = {},
    idempotencyKey?: string,
  ) {
    const { description, ...rest } = overrides;

    const created = await service.create(
      {
        amountMinor: 150_000n,
        currency: 'XAF',
        ...rest,
        /* Every row this suite writes carries the run tag, which is what makes
           `search` a reliable way to scope a count to this test run even on a
           database full of seeded data. */
        description: `${RUN_TAG} ${description ?? 'payout'}`,
      },
      idempotencyKey,
    );
    createdIds.add(created.id);
    return created;
  }

  /** A plain timer. Used only to order the deterministic lock test below. */
  function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ──────────────────────────────────────────────────────────── creation ────

  describe('create', () => {
    it('starts PENDING with a server-generated reference and a creation history row', async () => {
      const created = await createPending();

      expect(created.status).toBe(TransactionStatus.PENDING);
      expect(created.reference).toMatch(/^TXN-[A-Z0-9]{10}$/);
      expect(created.statusHistory).toHaveLength(1);
      expect(created.statusHistory?.[0]).toMatchObject({
        /* Null, so the timeline starts at creation rather than at the first
           decision. */
        fromStatus: null,
        toStatus: TransactionStatus.PENDING,
      });
      /* Both decisions offered, read from the state machine rather than
         hard-coded by the response builder. */
      expect([...(created.allowedTransitions ?? [])].sort()).toEqual([
        TransactionStatus.APPROVED,
        TransactionStatus.REJECTED,
      ]);
    });

    it('serialises the amount as a string, losslessly at the 64-bit boundary', async () => {
      /* MAX_SAFE_INTEGER is the largest value a JSON number can carry without
         rounding, so it is exactly the value that distinguishes a
         string-serialised amount from a number-serialised one. A number
         response would come back as 9007199254740991 here and as a rounded
         value for anything above, which is the bug this test exists for. */
      const created = await createPending({
        amountMinor: BigInt(Number.MAX_SAFE_INTEGER),
      });

      expect(created.amountMinor).toBe('9007199254740991');
      expect(typeof created.amountMinor).toBe('string');

      /* And the database really holds the full integer, not a double that
         happened to round-trip. */
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(stored.amountMinor).toBe(9_007_199_254_740_991n);
    });

    it('stores and returns the largest value the column can hold', async () => {
      /* The service's input is a bigint, so the only bound that applies below
         the DTO is the column's. Asserting the extreme proves the whole path,
         Prisma's parameter binding included, carries 64 bits rather than
         quietly narrowing somewhere; the DTO's own spec covers which wire
         forms are allowed to reach this value. */
      const created = await createPending({
        amountMinor: MAX_AMOUNT_MINOR,
      });

      expect(created.amountMinor).toBe('9223372036854775807');

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: created.id },
      });
      expect(stored.amountMinor).toBe(MAX_AMOUNT_MINOR);
    });

    it('defaults the currency to XAF', async () => {
      const created = await createPending({ currency: undefined });
      expect(created.currency).toBe('XAF');
    });

    /* Forced against the real unique index on purpose. Where Prisma reports
       the violated constraint depends on the driver, so a hand-built P2002
       would only prove the code matches the error the test invented. */
    it('regenerates the reference when the generated one is already taken', async () => {
      const existing = await createPending();

      forcedReferences.push(existing.reference);
      const created = await createPending();

      expect(created.reference).not.toBe(existing.reference);
      expect(created.reference).toMatch(/^TXN-/);
    });

    it('gives up after three collisions instead of retrying forever', async () => {
      const existing = await createPending();

      forcedReferences.push(
        existing.reference,
        existing.reference,
        existing.reference,
      );

      await expect(createPending()).rejects.toMatchObject({ code: 'P2002' });
      expect(forcedReferences).toHaveLength(0);
    });
  });

  // ─────────────────────────────────────────────── database constraints ────

  /* These bypass the service and the DTOs entirely, because the point is what
     the table refuses when the application's validation is not in the way. */
  describe('what the database refuses on its own', () => {
    async function insertRaw(data: { amountMinor: bigint; currency: string }) {
      const row = await prisma.transaction.create({
        data: { reference: `RAW-${randomUUID()}`, ...data },
      });
      createdIds.add(row.id);
      return row;
    }

    it('refuses a zero amount', async () => {
      await expect(
        insertRaw({ amountMinor: 0n, currency: 'XAF' }),
      ).rejects.toThrow(/transactions_amountMinor_positive/);
    });

    it('refuses a negative amount', async () => {
      await expect(
        insertRaw({ amountMinor: -1n, currency: 'XAF' }),
      ).rejects.toThrow(/transactions_amountMinor_positive/);
    });

    it('refuses a currency that is not three capital letters', async () => {
      await expect(
        insertRaw({ amountMinor: 1n, currency: 'xaf' }),
      ).rejects.toThrow(/transactions_currency_iso4217_shape/);
    });

    it('accepts a well-formed code outside the API allow-list, which is policy and not shape', async () => {
      const row = await insertRaw({ amountMinor: 1n, currency: 'JPY' });
      expect(row.currency).toBe('JPY');
    });
  });

  describe('create with an Idempotency-Key', () => {
    it('returns the first transaction instead of creating a second', async () => {
      const key = `key-${randomUUID()}`;
      const first = await createPending({ description: 'idempotent' }, key);
      const second = await createPending({ description: 'idempotent' }, key);

      expect(second.id).toBe(first.id);
      expect(second.reference).toBe(first.reference);

      const rows = await prisma.transaction.count({
        where: { description: { contains: `${RUN_TAG} idempotent` } },
      });
      expect(rows).toBe(1);
    });

    it('treats a different key as a different create', async () => {
      const first = await createPending(
        { description: 'distinct' },
        `key-${randomUUID()}`,
      );
      const second = await createPending(
        { description: 'distinct' },
        `key-${randomUUID()}`,
      );

      expect(second.id).not.toBe(first.id);
    });

    it('reflects the transaction as it is now, not as it was when first created', async () => {
      /* Documents the known limitation rather than pretending it is not there:
         the store holds an id and re-reads, so a retry after a decision sees
         the decided transaction. A true idempotent replay would return the
         original 201 body verbatim, which needs the persisted key table
         described in IdempotencyStore. */
      const key = `key-${randomUUID()}`;
      const first = await createPending({ description: 'replay' }, key);
      await service.approve(first.id);

      const replay = await createPending({ description: 'replay' }, key);
      expect(replay.id).toBe(first.id);
      expect(replay.status).toBe(TransactionStatus.APPROVED);
    });
  });

  // ──────────────────────────────────────────────────────────── decisions ────

  describe('approve', () => {
    it('moves PENDING to APPROVED and records the decision', async () => {
      const created = await createPending();
      const approved = await service.approve(
        created.id,
        'Beneficiary verified',
      );

      expect(approved.status).toBe(TransactionStatus.APPROVED);
      /* Terminal, so the API offers nothing further. */
      expect(approved.allowedTransitions).toHaveLength(0);

      expect(approved.statusHistory).toHaveLength(2);
      /* Oldest first, which is what the detail page renders top to bottom. */
      expect(approved.statusHistory?.[0].fromStatus).toBeNull();
      expect(approved.statusHistory?.[1]).toMatchObject({
        fromStatus: TransactionStatus.PENDING,
        toStatus: TransactionStatus.APPROVED,
        reason: 'Beneficiary verified',
      });
    });

    it('records a null reason rather than an empty string when none is given', async () => {
      const created = await createPending();
      const approved = await service.approve(created.id);

      expect(approved.statusHistory?.[1].reason).toBeNull();
    });
  });

  describe('reject', () => {
    it('moves PENDING to REJECTED with the reason', async () => {
      const created = await createPending();
      const rejected = await service.reject(
        created.id,
        'Sanctions screening hit',
      );

      expect(rejected.status).toBe(TransactionStatus.REJECTED);
      expect(rejected.statusHistory?.[1]).toMatchObject({
        fromStatus: TransactionStatus.PENDING,
        toStatus: TransactionStatus.REJECTED,
        reason: 'Sanctions screening hit',
      });
    });
  });

  describe('an already decided transaction', () => {
    it("refuses a second approval with 409 and the machine's explanation", async () => {
      const created = await createPending();
      await service.approve(created.id);

      await expect(service.approve(created.id)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.approve(created.id)).rejects.toThrow(
        /already approved/i,
      );
    });

    it('refuses rejection after approval with 409', async () => {
      const created = await createPending();
      await service.approve(created.id);

      await expect(service.reject(created.id)).rejects.toThrow(
        ConflictException,
      );
    });

    it('refuses approval after rejection with 409', async () => {
      const created = await createPending();
      await service.reject(created.id);

      await expect(service.approve(created.id)).rejects.toThrow(
        ConflictException,
      );
    });

    it('writes no extra history row for the refused attempt', async () => {
      /* The whole decision runs in one database transaction, so a refusal must
         leave nothing behind. If the history row were written before the guard,
         or outside the transaction, this count would be 3. */
      const created = await createPending();
      await service.approve(created.id);
      await expect(service.reject(created.id)).rejects.toThrow(
        ConflictException,
      );

      const history = await prisma.transactionStatusHistory.count({
        where: { transactionId: created.id },
      });
      expect(history).toBe(2);
    });
  });

  describe('a transaction that does not exist', () => {
    const missingId = randomUUID();

    it('is a 404 on read', async () => {
      await expect(service.findOne(missingId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('is a 404 on approve, not a 409', async () => {
      /* The distinction matters: 409 tells a client "someone beat you to it",
         which would send it looking for a decision that never happened. */
      await expect(service.approve(missingId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('is a 404 on reject', async () => {
      await expect(service.reject(missingId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ────────────────────────────────────────────────────────── concurrency ────

  describe('two decisions racing the same pending transaction', () => {
    /**
     * ── THE MECHANISM, FOR ALL THREE TESTS BELOW ──────────────────────────
     * Each decision opens its own database transaction on its own pooled
     * connection and issues
     *
     *     UPDATE transactions SET status = $1 WHERE id = $2 AND status = 'PENDING'
     *
     * Whichever statement reaches the row first takes the row lock. The other
     * blocks, and when the first commits, READ COMMITTED makes the blocked
     * UPDATE re-evaluate its WHERE against the newly committed row, find a
     * terminal status instead of PENDING, and match nothing. That is
     * `count === 0`, which becomes the 409.
     *
     * No assertion says "approve wins". Which one wins is up to the scheduler,
     * and asserting on it would make the test flaky. The guarantee is that
     * exactly one does.
     *
     * ── HOW HARD EACH TEST PUSHES ─────────────────────────────────────────
     * The first is the readable, canonical case, and it was measured against a
     * deliberately broken read-then-write implementation of `decide`: it
     * passed anyway, five runs out of five, because two calls started in the
     * same tick tend to be serialised by connection acquisition before either
     * reaches the row. It is kept for its end-state assertions, not as the
     * proof. The two that follow do the proving, and both fail against that
     * broken implementation.
     */
    it('lets exactly one win and tells the other it is too late', async () => {
      const created = await createPending({ description: 'race-of-two' });

      const outcomes = await Promise.allSettled([
        service.approve(created.id, 'approved by reviewer A'),
        service.reject(created.id, 'rejected by reviewer B'),
      ]);

      const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
      const rejected = outcomes.filter((o) => o.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const failure = rejected[0];
      /* A 409, not a 500: the loser is told the state changed under it, which
         is a thing it can act on, rather than being told the server broke. */
      expect(failure.status === 'rejected' && failure.reason).toBeInstanceOf(
        ConflictException,
      );

      /* And the row agrees with the winner. */
      const winner = fulfilled[0];
      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: created.id },
        include: { statusHistory: true },
      });
      expect(winner.status === 'fulfilled' && winner.value.status).toBe(
        stored.status,
      );
      expect(stored.status).not.toBe(TransactionStatus.PENDING);

      /* The point of the audit table: one creation row, one decision row. Two
           decision rows here would mean the transaction was decided twice,
           which is what the conditional update exists to prevent. */
      expect(stored.statusHistory).toHaveLength(2);
      expect(
        stored.statusHistory.filter(
          (h) => h.fromStatus === TransactionStatus.PENDING,
        ),
      ).toHaveLength(1);
    });

    it('refuses a decision whose row lock was taken by an uncommitted transaction', async () => {
      /**
       * ── THE DETERMINISTIC VERSION OF THE RACE ───────────────────────────
       * Starting two requests and hoping they overlap is not a proof; the
       * scheduler decides, and when it serialises them a broken
       * implementation passes. This test constructs the overlap instead of
       * waiting for it, so it is the one that actually demonstrates the
       * database guarantee.
       *
       * A transaction is held open with the row already updated and not yet
       * committed. The service's decision is started while that lock is held,
       * so its UPDATE is parked inside Postgres rather than racing in
       * JavaScript. Releasing the holder commits, the parked UPDATE wakes,
       * re-reads the row under READ COMMITTED, sees REJECTED where it required
       * PENDING, and matches nothing.
       *
       * This is also exactly where a read-then-write implementation gives the
       * wrong answer, and it does so every time rather than occasionally: its
       * SELECT does not block on an uncommitted write, so it reads the stale
       * PENDING, passes its in-process check, and then its unconditional
       * UPDATE blocks, waits for the commit and overwrites the committed
       * decision. Approval wins over a rejection that already happened, with
       * two decision rows in the history and no error anywhere.
       */
      const created = await createPending({ description: 'lock-contention' });

      let releaseHolder: () => void = () => undefined;
      const holderMayCommit = new Promise<void>((resolve) => {
        releaseHolder = resolve;
      });

      /* The competing decision, issued directly so the test controls when it
         commits. `timeout` is raised because this transaction is deliberately
         slow, and 5s is the default for an interactive transaction. */
      const holder = prisma.$transaction(
        async (tx) => {
          const updated = await tx.transaction.updateMany({
            where: { id: created.id, status: TransactionStatus.PENDING },
            data: { status: TransactionStatus.REJECTED },
          });
          expect(updated.count).toBe(1);

          await tx.transactionStatusHistory.create({
            data: {
              transactionId: created.id,
              fromStatus: TransactionStatus.PENDING,
              toStatus: TransactionStatus.REJECTED,
              reason: 'held open by the test',
            },
          });

          /* The row lock is held until the test lets go. */
          await holderMayCommit;
        },
        { timeout: 10_000 },
      );

      /* Let the holder reach its UPDATE and take the lock before the service
         call starts, so the ordering under test is the one described above and
         not the reverse. */
      await delay(250);

      const blocked = service.approve(
        created.id,
        'approved while the lock was held',
      );

      /* And let the service's UPDATE reach the row and park on the lock. If it
         had not blocked, it would already have resolved. */
      await delay(250);

      releaseHolder();
      await holder;

      await expect(blocked).rejects.toThrow(ConflictException);
      /* The message comes from the state machine, read after the loss, so the
         caller is told what the transaction actually is now. */
      await expect(blocked).rejects.toThrow(
        /is rejected and can no longer be changed/i,
      );

      const stored = await prisma.transaction.findUniqueOrThrow({
        where: { id: created.id },
        include: { statusHistory: true },
      });
      /* The committed decision stands. The late approval changed nothing. */
      expect(stored.status).toBe(TransactionStatus.REJECTED);
      expect(stored.statusHistory).toHaveLength(2);
    });

    it('holds with eight concurrent decisions, not just two', async () => {
      /* Two requests can pass a broken implementation by luck, because the
         window is small and the scheduler may serialise them anyway. Eight
         makes a genuine overlap near-certain, and it is the shape of the real
         incident: a client retrying a request it believes timed out, several
         times, while the original is still running. */
      const created = await createPending({ description: 'race-of-eight' });

      const attempts = Array.from({ length: 8 }, (_unused, index) =>
        index % 2 === 0
          ? service.approve(created.id, `approve ${index}`)
          : service.reject(created.id, `reject ${index}`),
      );

      const outcomes = await Promise.allSettled(attempts);

      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);

      const failures = outcomes.filter(
        (o): o is PromiseRejectedResult => o.status === 'rejected',
      );
      expect(failures).toHaveLength(7);
      /* Every loser gets a 409. If any had received a 500, that would mean a
         serialization failure or a lock timeout surfaced raw, and the client
         could not tell a lost race from a broken server. */
      for (const failure of failures) {
        expect(failure.reason).toBeInstanceOf(ConflictException);
      }

      const history = await prisma.transactionStatusHistory.count({
        where: { transactionId: created.id },
      });
      expect(history).toBe(2);
    });
  });

  // ──────────────────────────────────────────────────────────────── list ────

  describe('list', () => {
    it('pages through rows that tie on the sort key without repeating or skipping any', async () => {
      const created = await Promise.all(
        Array.from({ length: 7 }, () =>
          createPending({ description: 'tie', amountMinor: 777n }),
        ),
      );

      const seen: string[] = [];
      for (let page = 1; page <= 4; page += 1) {
        const result = await service.list({
          search: `${RUN_TAG} tie`,
          sort: 'amountMinor:asc',
          page,
          pageSize: 2,
        });
        seen.push(...result.data.map((row) => row.id));
      }

      /* Every row exactly once. Seven identical amounts have no order of
         their own, so this only holds because the sort ends in the id. */
      expect(seen).toHaveLength(7);
      expect(new Set(seen)).toEqual(new Set(created.map((row) => row.id)));
      /* And the order within the tie is the documented one, id descending. */
      expect(seen).toEqual([...seen].sort().reverse());
    });

    it('returns the documented envelope with amounts as strings', async () => {
      await createPending({ description: 'envelope', amountMinor: 1n });

      const page = await service.list({ search: `${RUN_TAG} envelope` });

      expect(page.meta).toEqual({
        page: 1,
        pageSize: 20,
        total: 1,
        totalPages: 1,
      });
      expect(page.data).toHaveLength(1);
      expect(page.data[0].amountMinor).toBe('1');
      /* List rows carry no timeline, by design. */
      expect(page.data[0].statusHistory).toBeUndefined();
    });

    it('matches the search term against the description, case-insensitively', async () => {
      await createPending({ description: 'Douala Settlement' });

      const page = await service.list({
        search: `${RUN_TAG} douala settlement`,
      });
      expect(page.meta.total).toBe(1);
    });

    it('matches the search term against the reference', async () => {
      const created = await createPending();

      const page = await service.list({
        search: created.reference.toLowerCase(),
      });
      expect(page.data.map((row) => row.id)).toContain(created.id);
    });

    it('filters by status', async () => {
      const approved = await createPending({ description: 'status-filter' });
      await createPending({ description: 'status-filter' });
      await service.approve(approved.id);

      const pending = await service.list({
        search: `${RUN_TAG} status-filter`,
        status: TransactionStatus.PENDING,
      });

      expect(pending.meta.total).toBe(1);
      expect(pending.data[0].id).not.toBe(approved.id);
    });

    it('paginates, and reports a total that spans every page', async () => {
      for (let i = 0; i < 5; i += 1) {
        await createPending({
          description: 'paging',
          amountMinor: BigInt(100 + i),
        });
      }

      const first = await service.list({
        search: `${RUN_TAG} paging`,
        pageSize: 2,
      });
      expect(first.data).toHaveLength(2);
      expect(first.meta).toMatchObject({
        page: 1,
        pageSize: 2,
        total: 5,
        totalPages: 3,
      });

      const last = await service.list({
        search: `${RUN_TAG} paging`,
        pageSize: 2,
        page: 3,
      });
      expect(last.data).toHaveLength(1);
    });

    it('reports zero pages when nothing matches, rather than one empty page', async () => {
      const page = await service.list({
        search: `${RUN_TAG} nothing-matches-this`,
      });

      expect(page.data).toEqual([]);
      expect(page.meta.total).toBe(0);
      expect(page.meta.totalPages).toBe(0);
    });

    it('sorts by amount when asked, and by newest first by default', async () => {
      await createPending({ description: 'sorting', amountMinor: 10n });
      await createPending({ description: 'sorting', amountMinor: 30n });
      await createPending({ description: 'sorting', amountMinor: 20n });

      const byAmount = await service.list({
        search: `${RUN_TAG} sorting`,
        sort: 'amountMinor:desc',
      });
      expect(byAmount.data.map((row) => row.amountMinor)).toEqual([
        '30',
        '20',
        '10',
      ]);

      /* Default order is newest first, and these were created in sequence, so
         the last one created leads. Compared on createdAt rather than on the
         insertion order of the amounts, because two rows can share a
         millisecond and this assertion must not depend on that. */
      const byDefault = await service.list({ search: `${RUN_TAG} sorting` });
      const timestamps = byDefault.data.map((row) => Date.parse(row.createdAt));
      expect([...timestamps].sort((a, b) => b - a)).toEqual(timestamps);
    });
  });

  // ─────────────────────────────────────────────────────────────── stats ────

  /**
   * ── WHY EVERY TEST HERE PASSES A `search` ─────────────────────────────────
   * The stats endpoint honours the list filters, and that is what makes it
   * testable against a developer's seeded database at all: scoping to the run
   * tag turns "the whole table" into "the rows this test created", so the
   * assertions can be exact totals rather than inequalities. A global-only
   * stats endpoint could only be tested by truncating the database first,
   * which is both slower and hostile to anyone running the suite locally.
   */
  describe('stats', () => {
    it('groups the pending value by currency and never sums across them', async () => {
      await createPending({
        description: 'currencies',
        currency: 'XAF',
        amountMinor: 1_000n,
      });
      await createPending({
        description: 'currencies',
        currency: 'XAF',
        amountMinor: 500n,
      });
      await createPending({
        description: 'currencies',
        currency: 'USD',
        amountMinor: 250n,
      });

      const stats = await service.stats({
        search: `${RUN_TAG} currencies`,
      });

      /* One entry per currency, ordered by currency, each total confined to
         its own currency. */
      expect(stats.pendingByCurrency).toEqual([
        { currency: 'USD', amountMinor: '250', count: 1 },
        { currency: 'XAF', amountMinor: '1500', count: 2 },
      ]);

      /* The number that must not exist anywhere in the response: 1500 XAF
         plus 250 USD. It is wrong in both currencies, and an implementation
         that aggregated on amount alone would produce it while every other
         assertion in this suite still passed. */
      expect(
        stats.pendingByCurrency.map((row) => row.amountMinor),
      ).not.toContain('1750');
    });

    it('carries a pending total above Number.MAX_SAFE_INTEGER as an exact string', async () => {
      /* ── THE TEST THE BigInt DECISION EXISTS FOR ─────────────────────────
         A single amount cannot exceed MAX_SAFE_INTEGER, because the create
         DTO rejects it. A SUM of two legal amounts can, and does here. This
         is the case where a JSON number would corrupt data that every
         individual row carried safely.

         The two amounts are chosen to make the total ODD. Doubles above 2^53
         are spaced two apart, so an even total such as MAX_SAFE_INTEGER
         doubled would survive a round trip through a number by luck and the
         test would prove nothing. An odd total cannot be represented at all. */
      await createPending({
        description: 'overflow',
        currency: 'USD',
        amountMinor: BigInt(Number.MAX_SAFE_INTEGER),
      });
      await createPending({
        description: 'overflow',
        currency: 'USD',
        amountMinor: BigInt(Number.MAX_SAFE_INTEGER) - 1n,
      });

      const stats = await service.stats({ search: `${RUN_TAG} overflow` });

      expect(stats.pendingByCurrency).toHaveLength(1);
      const [usd] = stats.pendingByCurrency;

      /* 9007199254740991 + 9007199254740990, exact. */
      expect(usd.amountMinor).toBe('18014398509481981');
      expect(typeof usd.amountMinor).toBe('string');

      /* And the proof that the string is doing real work: the same value as a
         JavaScript number is a different number. Had the mapper returned a
         number, the client would have received 18014398509481980 and nothing
         anywhere would have raised an error. */
      expect(Number(usd.amountMinor).toString()).not.toBe(usd.amountMinor);

      /* The database holds it exactly too, so the sum is exact end to end and
         not merely stringified consistently. Postgres sums BIGINT as NUMERIC,
         which is unbounded, and JavaScript BigInt is arbitrary precision. */
      expect(BigInt(usd.amountMinor)).toBe(18_014_398_509_481_981n);
    });

    it('includes statuses with no rows as zero rather than omitting them', async () => {
      await createPending({ description: 'zeroes' });

      const stats = await service.stats({ search: `${RUN_TAG} zeroes` });

      /* GROUP BY returns no row for APPROVED or REJECTED here. They are in
         the response anyway, because a missing key and a zero are
         indistinguishable to a client that has to guess. */
      expect(stats.countsByStatus).toEqual({
        PENDING: 1,
        APPROVED: 0,
        REJECTED: 0,
      });
      expect(Object.keys(stats.countsByStatus).sort()).toEqual([
        'APPROVED',
        'PENDING',
        'REJECTED',
      ]);
    });

    it('counts each status and keeps decided amounts out of the pending value', async () => {
      const toApprove = await createPending({
        description: 'mixed',
        amountMinor: 900n,
      });
      const toReject = await createPending({
        description: 'mixed',
        amountMinor: 700n,
      });
      await createPending({ description: 'mixed', amountMinor: 100n });
      await service.approve(toApprove.id);
      await service.reject(toReject.id);

      const stats = await service.stats({ search: `${RUN_TAG} mixed` });

      expect(stats.countsByStatus).toEqual({
        PENDING: 1,
        APPROVED: 1,
        REJECTED: 1,
      });
      /* 100, not 1700. The pending value is what is still waiting on a human,
         which is the only figure the header's "pending" label can mean. */
      expect(stats.pendingByCurrency).toEqual([
        { currency: 'XAF', amountMinor: '100', count: 1 },
      ]);
    });

    it('reports the oldest pending creation time, across currencies and ignoring decided rows', async () => {
      const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1_000);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1_000);

      /* The oldest pending row is deliberately in a different currency from
         the rest, because the service folds the overall minimum out of the
         per-currency minimums. A fold that only looked at the first group, or
         at the largest one, would pass without this. */
      const oldestPending = await createPending({
        description: 'oldest',
        currency: 'USD',
      });
      await createPending({ description: 'oldest', currency: 'XAF' });
      const decidedButOlder = await createPending({ description: 'oldest' });
      await service.approve(decidedButOlder.id);

      await prisma.transaction.update({
        where: { id: oldestPending.id },
        data: { createdAt: sixDaysAgo },
      });
      /* Older than everything, and already decided. It must not be reported:
         the dashboard turns this field into "oldest waiting N days", and a
         decided transaction is not waiting. */
      await prisma.transaction.update({
        where: { id: decidedButOlder.id },
        data: { createdAt: thirtyDaysAgo },
      });

      const stats = await service.stats({ search: `${RUN_TAG} oldest` });

      /* A timestamp, not "6 days ago". The client phrases it, and can
         re-phrase it as the page stays open. */
      expect(stats.oldestPendingCreatedAt).toBe(sixDaysAgo.toISOString());
    });

    it('returns zeroes and a null oldest-pending for an empty set instead of throwing', async () => {
      /* An empty result set is the state a fresh deployment is in, and it is
         where a naive implementation divides by zero, reads `[0]` of an empty
         aggregate, or returns `_sum: null` straight to the client. */
      const stats = await service.stats({
        search: `${RUN_TAG} nothing-matches-this`,
      });

      expect(stats).toEqual({
        countsByStatus: { PENDING: 0, APPROVED: 0, REJECTED: 0 },
        pendingByCurrency: [],
        oldestPendingCreatedAt: null,
      });
    });

    it('describes the filtered set, so a non-pending filter has no pending value', async () => {
      /* The documented consequence of sharing the list filters: asking for
         approved transactions returns a summary in which nothing is pending.
         That is the answer to the question asked, and the alternative, a
         header describing the whole table while the rows below it are
         filtered, is a strip a reviewer has to learn to ignore. */
      const approved = await createPending({
        description: 'filtered',
        amountMinor: 400n,
      });
      await createPending({ description: 'filtered', amountMinor: 300n });
      await service.approve(approved.id);

      const stats = await service.stats({
        search: `${RUN_TAG} filtered`,
        status: TransactionStatus.APPROVED,
      });

      expect(stats.countsByStatus).toEqual({
        PENDING: 0,
        APPROVED: 1,
        REJECTED: 0,
      });
      expect(stats.pendingByCurrency).toEqual([]);
      expect(stats.oldestPendingCreatedAt).toBeNull();
    });

    it('agrees with the list endpoint on what the filters select', async () => {
      /* The reason the where-clause builder is shared rather than written
         twice. A header whose total disagrees with the rows under it is the
         bug that drift produces, and it is invisible until a user counts. */
      await createPending({ description: 'agreement' });
      await createPending({ description: 'agreement' });

      const filters = { search: `${RUN_TAG} agreement` };
      const [page, stats] = await Promise.all([
        service.list(filters),
        service.stats(filters),
      ]);

      const summed = Object.values(stats.countsByStatus).reduce(
        (total, count) => total + count,
        0,
      );
      expect(summed).toBe(page.meta.total);
    });
  });

  // ────────────────────────────────────────────────────────────── export ────

  /**
   * ── WHAT IS TESTED HERE RATHER THAN IN THE MAPPER SPEC ────────────────────
   * transaction-csv.mapper.spec.ts owns everything about one row's text:
   * formula injection, RFC 4180 quoting, the currency exponents, the dates.
   * None of it needs a database.
   *
   * What needs one is the part that selects and walks rows: that the export
   * contains exactly the set the list endpoint would show for the same query,
   * that the batched keyset walk emits every row once and in order, and that
   * the row cap refuses rather than truncates. Those are the failures that
   * would make a reconciliation wrong while every byte of every line was
   * perfectly formatted.
   */
  describe('exportCsv', () => {
    /** Collect the stream, which is what the controller does with it. */
    async function collect(chunks: AsyncIterable<string>): Promise<string> {
      let csv = '';
      for await (const chunk of chunks) {
        csv += chunk;
      }
      return csv;
    }

    /**
     * The ids in the file, in file order.
     *
     * Split naively on CRLF and commas, which is only safe because every
     * description this suite writes is plain text. The quoting and the
     * newline-inside-a-field case are proved against a real RFC 4180 parser in
     * the mapper spec, which is where they belong.
     */
    function idsIn(csv: string): string[] {
      return csv
        .split('\r\n')
        .slice(1)
        .filter((line) => line.length > 0)
        .map((line) => line.split(',')[0]);
    }

    it('contains exactly the set the list endpoint returns, in the same order', async () => {
      /* ═══════════════════════════════════════════════════════════════════
           THE TEST THAT STOPS THE EXPORT AND THE QUEUE DRIFTING APART
         ═══════════════════════════════════════════════════════════════════
         The export's entire promise is "this is the rows you are looking at".
         A second where-clause builder, or a forgotten filter, breaks that
         promise silently: the file looks right, it is just not the set the
         reviewer saw. Comparing the two outputs for one query is the only
         assertion that fails when they diverge. */
      const scope = `${RUN_TAG} export-parity`;
      const approved = await createPending({ description: scope });
      await createPending({ description: scope, currency: 'USD' });
      await createPending({ description: scope, amountMinor: 999n });
      await service.approve(approved.id);

      for (const filters of [
        { search: scope },
        { search: scope, status: TransactionStatus.PENDING },
        { search: scope, status: TransactionStatus.APPROVED },
        { search: scope, status: TransactionStatus.REJECTED },
      ]) {
        const [page, exported] = await Promise.all([
          /* The list's own default sort is newest first, which is the order
             the export fixes, so the two are comparable element by element and
             not just as sets. */
          service.list({ ...filters, pageSize: 100 }),
          service.exportCsv(filters),
        ]);

        const csv = await collect(exported.chunks);

        expect(idsIn(csv)).toEqual(page.data.map((row) => row.id));
        /* And the count the controller sends as a header is the number of data
           rows actually in the file, which is what lets a client detect a
           truncated download. */
        expect(exported.rowCount).toBe(page.meta.total);
      }
    });

    it('ignores pagination: one page of the list is not one export', async () => {
      /* The export is the whole filtered set by construction. `page` and
         `pageSize` are rejected at the DTO, so the only way to get this wrong
         is for the service to apply a default page size, and this is what
         would catch that. */
      const scope = `${RUN_TAG} export-whole-set`;
      for (let index = 0; index < 5; index += 1) {
        await createPending({ description: scope });
      }

      const [firstPage, exported] = await Promise.all([
        service.list({ search: scope, pageSize: 2 }),
        service.exportCsv({ search: scope }),
      ]);

      expect(firstPage.data).toHaveLength(2);
      expect(idsIn(await collect(exported.chunks))).toHaveLength(5);
    });

    it('emits every row exactly once across batch boundaries', async () => {
      /* ── WHY THE BATCH SIZE IS FORCED TO ONE ─────────────────────────────
         The keyset walk is the part of the export most likely to lose or
         repeat a row, and at the real batch size of 500 no test of a sane size
         crosses a boundary, so the walk would never run more than once.
         Batching at one row makes every iteration a boundary. Seven rows share
         a description and some will share a createdAt millisecond, which is
         exactly the tie the id tie-break exists for: without it, a tie
         straddling a boundary is dropped or duplicated. */
      const scope = `${RUN_TAG} export-batching`;
      const created = await Promise.all(
        Array.from({ length: 7 }, () => createPending({ description: scope })),
      );

      const exported = await service.exportCsv({ search: scope }, 1);
      const ids = idsIn(await collect(exported.chunks));

      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
      expect([...ids].sort()).toEqual(created.map((row) => row.id).sort());
    });

    it('writes one BOM and one header line, however many batches there are', async () => {
      /* A BOM or a header per batch is the obvious way to get this wrong, and
         the symptom is a stray row in the middle of the file that a reviewer
         reads as data. */
      const scope = `${RUN_TAG} export-preamble`;
      await createPending({ description: scope });
      await createPending({ description: scope });
      await createPending({ description: scope });

      const csv = await collect(
        (await service.exportCsv({ search: scope }, 1)).chunks,
      );

      expect(csv.startsWith(UTF8_BOM)).toBe(true);
      expect(csv.split(UTF8_BOM)).toHaveLength(2);
      expect(
        csv.slice(UTF8_BOM.length).startsWith(TRANSACTION_CSV_HEADER),
      ).toBe(true);
      expect(csv.split('amount_minor')).toHaveLength(2);
    });

    it('exports XAF with no decimals and USD with two from the same request', async () => {
      /* One request, two currencies, one minor-unit integer. An export that
         divided everything by 100, or nothing by 100, passes a single-currency
         test and fails this one. */
      const scope = `${RUN_TAG} export-currencies`;
      await createPending({
        description: scope,
        currency: 'XAF',
        amountMinor: 150_000n,
      });
      await createPending({
        description: scope,
        currency: 'USD',
        amountMinor: 150_000n,
      });

      const csv = await collect(
        (await service.exportCsv({ search: scope })).chunks,
      );

      expect(csv).toContain(',XAF,150000,150000,');
      expect(csv).toContain(',USD,150000,1500.00,');
    });

    it('carries an amount above Number.MAX_SAFE_INTEGER exactly', async () => {
      /* Asserted through the real column as well as the formatter, because a
         narrowing anywhere between Postgres and the file, in the driver or in
         Prisma's deserialisation, would show up here and nowhere else. */
      const scope = `${RUN_TAG} export-overflow`;
      await createPending({
        description: scope,
        currency: 'USD',
        amountMinor: MAX_AMOUNT_MINOR,
      });

      const csv = await collect(
        (await service.exportCsv({ search: scope })).chunks,
      );

      expect(csv).toContain(',USD,9223372036854775807,92233720368547758.07,');
      expect(csv).not.toContain('9223372036854775808');
    });

    it('returns a header and no data rows when nothing matches', async () => {
      const exported = await service.exportCsv({
        search: `${RUN_TAG} nothing-matches-this`,
      });
      const csv = await collect(exported.chunks);

      /* A file with the columns in it, not an empty body: the reviewer who
         filtered too hard gets a spreadsheet that says so, and a script gets
         a parseable file with zero rows. */
      expect(exported.rowCount).toBe(0);
      expect(csv).toBe(UTF8_BOM + TRANSACTION_CSV_HEADER);
    });

    it('refuses an export larger than the row cap instead of truncating it', async () => {
      /* ── WHY THE COUNT IS STUBBED ────────────────────────────────────────
         The cap is 50,000 rows and the behaviour under test is a refusal, so
         creating 50,001 rows would spend a minute of every test run proving
         something that depends only on the comparison. The stub replaces
         exactly the one call the decision reads, and the rest of the method,
         including the fact that nothing is streamed, is real.

         The assertion that matters as much as the status: the message names
         both numbers, so a reviewer is told what to do rather than being told
         "too large". */
      const count = vi
        .spyOn(prisma.transaction, 'count')
        .mockResolvedValue(MAX_EXPORT_ROWS + 1);

      try {
        await expect(service.exportCsv({})).rejects.toThrow(
          BadRequestException,
        );
        await expect(service.exportCsv({})).rejects.toThrow(
          new RegExp(
            `${MAX_EXPORT_ROWS + 1} rows.*limit is ${MAX_EXPORT_ROWS}`,
          ),
        );
      } finally {
        count.mockRestore();
      }
    });

    it('allows an export of exactly the cap, so the bound is not off by one', async () => {
      const count = vi
        .spyOn(prisma.transaction, 'count')
        .mockResolvedValue(MAX_EXPORT_ROWS);

      try {
        const exported = await service.exportCsv({});
        expect(exported.rowCount).toBe(MAX_EXPORT_ROWS);
      } finally {
        count.mockRestore();
      }
    });
  });
});
