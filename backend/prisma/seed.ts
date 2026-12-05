import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient, TransactionStatus } from '@prisma/client';
import { generateReference } from '../src/transactions/domain/reference.js';

/**
 * Development seed.
 *
 * ── TRUNCATING, NOT IDEMPOTENT. SAY IT OUT LOUD ───────────────────────────
 * This script deletes every transaction and every history row, then writes a
 * fresh set. It is not an upsert and it is not safe to point at anything but a
 * local or ephemeral database.
 *
 * That is the deliberate choice. An idempotent seed needs stable natural keys,
 * and the stable key here would be `reference`, which is generated randomly on
 * purpose. Faking fixed references to make the seed re-runnable would mean the
 * seeded data does not look like real data, and the first thing a reviewer
 * does with a dashboard is look at it. Truncating also guarantees the shape:
 * the status mix, the date spread and the amount range are exactly what this
 * file says, rather than whatever accumulated across five runs.
 *
 * The guard against the obvious accident is below.
 */

/* Hosts a destructive seed is allowed to run against. A seed that truncates is
   one typo in DATABASE_URL away from being an outage, and "we were careful"
   has never been a control. */
const ALLOWED_HOSTS = ['localhost', '127.0.0.1', 'db', 'postgres'];

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env.');
}

const host = new URL(connectionString).hostname;
if (!ALLOWED_HOSTS.includes(host)) {
  throw new Error(
    `Refusing to seed: DATABASE_URL points at "${host}", which is not a local database. ` +
      `This script truncates every transaction.`,
  );
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

/** A scenario, written so the dashboard reads like a real operations queue. */
type SeedTransaction = {
  amountMinor: bigint;
  currency: string;
  description: string;
  status: TransactionStatus;
  /** How long ago the transaction was created. */
  daysAgo: number;
  /** How long after creation the decision was made. Required when decided. */
  decidedAfterMinutes?: number;
  reason?: string;
};

/*
 * ── WHY THE DATA IS HAND-WRITTEN AND NOT GENERATED IN A LOOP ──────────────
 * A loop produces thirty rows that differ only by index, which hides every
 * layout and formatting problem the dashboard has: amounts of the same width,
 * descriptions of the same length, one currency, evenly spaced dates. These
 * rows deliberately include a 7-figure XAF payout next to a 2-figure EUR test,
 * truncation-length descriptions, several currencies, same-day clusters and
 * week-long gaps, because that is what shakes out the UI.
 *
 * Amounts are in minor units. XAF and XOF have no minor unit in circulation,
 * so 2500000 XAF is two and a half million francs, while 45000 EUR is 450.00.
 * The spread is intentional: it is the case where a column formatted for one
 * currency's magnitude looks wrong for another's.
 */
const SEED_TRANSACTIONS: SeedTransaction[] = [
  // ── Pending: the review queue, which is what the dashboard opens on ─────
  {
    amountMinor: 4_750_000n,
    currency: 'XAF',
    description: 'Merchant settlement, Douala agent network, batch 118',
    status: TransactionStatus.PENDING,
    daysAgo: 0,
  },
  {
    amountMinor: 125_000n,
    currency: 'XAF',
    description: 'Airtime top-up reversal, ticket SUP-9043',
    status: TransactionStatus.PENDING,
    daysAgo: 0,
  },
  {
    amountMinor: 89_900n,
    currency: 'EUR',
    description: 'Card acquirer refund, order 55-221894',
    status: TransactionStatus.PENDING,
    daysAgo: 1,
  },
  {
    amountMinor: 12_000_000n,
    currency: 'XAF',
    description:
      'Treasury rebalance to float account, requires two approvals under the 10M XAF policy',
    status: TransactionStatus.PENDING,
    daysAgo: 1,
  },
  {
    amountMinor: 3_200_000n,
    currency: 'XOF',
    description: 'Partner payout, Abidjan, invoice INV-2026-0442',
    status: TransactionStatus.PENDING,
    daysAgo: 2,
  },
  {
    amountMinor: 250_00n,
    currency: 'USD',
    description: 'Supplier invoice, SaaS annual renewal',
    status: TransactionStatus.PENDING,
    daysAgo: 3,
  },
  {
    amountMinor: 1_850_000n,
    currency: 'NGN',
    description: 'Lagos collection sweep to settlement account',
    status: TransactionStatus.PENDING,
    daysAgo: 4,
  },

  // ── Approved ────────────────────────────────────────────────────────────
  {
    amountMinor: 2_500_000n,
    currency: 'XAF',
    description: 'Savings withdrawal, customer 44718',
    status: TransactionStatus.APPROVED,
    daysAgo: 2,
    decidedAfterMinutes: 41,
  },
  {
    amountMinor: 75_000n,
    currency: 'XAF',
    description: 'Agent commission, week 48',
    status: TransactionStatus.APPROVED,
    daysAgo: 3,
    decidedAfterMinutes: 12,
  },
  {
    amountMinor: 450_00n,
    currency: 'EUR',
    description: 'Diaspora remittance, Paris to Yaounde',
    status: TransactionStatus.APPROVED,
    daysAgo: 5,
    decidedAfterMinutes: 6,
    reason: 'Beneficiary verified against existing payout history',
  },
  {
    amountMinor: 9_999_999n,
    currency: 'XAF',
    description: 'Bulk salary disbursement, 142 beneficiaries',
    status: TransactionStatus.APPROVED,
    daysAgo: 6,
    decidedAfterMinutes: 185,
    reason: 'Payroll file reconciled with HR manifest',
  },
  {
    amountMinor: 1_200_000n,
    currency: 'XOF',
    description: 'Cross-border settlement, Lome corridor',
    status: TransactionStatus.APPROVED,
    daysAgo: 8,
    decidedAfterMinutes: 22,
  },
  {
    amountMinor: 32_50n,
    currency: 'USD',
    description: 'Test transaction, payout rail smoke check',
    status: TransactionStatus.APPROVED,
    daysAgo: 9,
    decidedAfterMinutes: 2,
  },
  {
    amountMinor: 640_000n,
    currency: 'XAF',
    description: 'Utility bill aggregation, ENEO November',
    status: TransactionStatus.APPROVED,
    daysAgo: 11,
    decidedAfterMinutes: 58,
  },
  {
    amountMinor: 18_000_000n,
    currency: 'XAF',
    description: 'Institutional investor redemption, tranche 2',
    status: TransactionStatus.APPROVED,
    daysAgo: 13,
    decidedAfterMinutes: 240,
    reason: 'Signed instruction on file, compliance cleared',
  },
  {
    amountMinor: 95_000n,
    currency: 'NGN',
    description: 'Merchant refund, dispute 7781 resolved in customer favour',
    status: TransactionStatus.APPROVED,
    daysAgo: 16,
    decidedAfterMinutes: 33,
  },
  {
    amountMinor: 5_400_000n,
    currency: 'XAF',
    description: 'Agent float replenishment, Bafoussam region',
    status: TransactionStatus.APPROVED,
    daysAgo: 19,
    decidedAfterMinutes: 17,
  },
  {
    amountMinor: 210_00n,
    currency: 'EUR',
    description: 'Vendor payment, card scheme certification fees',
    status: TransactionStatus.APPROVED,
    daysAgo: 24,
    decidedAfterMinutes: 1_440,
  },
  {
    amountMinor: 880_000n,
    currency: 'XAF',
    description: 'Insurance premium collection, group policy 3302',
    status: TransactionStatus.APPROVED,
    daysAgo: 29,
    decidedAfterMinutes: 75,
  },
  {
    amountMinor: 7_250_000n,
    currency: 'XOF',
    description: 'Quarterly distributor settlement, Senegal',
    status: TransactionStatus.APPROVED,
    daysAgo: 34,
    decidedAfterMinutes: 95,
  },

  // ── Rejected: these are the rows whose reasons matter ───────────────────
  {
    amountMinor: 6_500_000n,
    currency: 'XAF',
    description: 'Withdrawal request, customer 90112',
    status: TransactionStatus.REJECTED,
    daysAgo: 4,
    decidedAfterMinutes: 28,
    reason: 'Beneficiary name does not match the account holder on file',
  },
  {
    amountMinor: 1_000_000n,
    currency: 'XAF',
    description:
      'Duplicate of TXN submitted 3 minutes earlier, same beneficiary',
    status: TransactionStatus.REJECTED,
    daysAgo: 7,
    decidedAfterMinutes: 9,
    reason: 'Duplicate submission, original already approved',
  },
  {
    amountMinor: 999_00n,
    currency: 'USD',
    description:
      'Outbound transfer, new beneficiary, first transaction on account',
    status: TransactionStatus.REJECTED,
    daysAgo: 10,
    decidedAfterMinutes: 310,
    reason:
      'Sanctions screening returned a possible match, escalated to compliance',
  },
  {
    amountMinor: 24_000_000n,
    currency: 'XAF',
    description: 'Corporate payout above the single-transaction limit',
    status: TransactionStatus.REJECTED,
    daysAgo: 14,
    decidedAfterMinutes: 47,
    reason: 'Exceeds the 20M XAF single-transaction limit, split into tranches',
  },
  {
    amountMinor: 45_000n,
    currency: 'NGN',
    description: 'Mobile money cash-out, agent 221',
    status: TransactionStatus.REJECTED,
    daysAgo: 18,
    decidedAfterMinutes: 14,
    reason: 'Insufficient agent float at the time of the request',
  },
  {
    amountMinor: 310_000n,
    currency: 'XOF',
    description: 'Bill payment, biller endpoint unreachable at submission',
    status: TransactionStatus.REJECTED,
    daysAgo: 22,
    decidedAfterMinutes: 61,
    reason: 'Biller confirmed the account number is closed',
  },
  {
    amountMinor: 15_00n,
    currency: 'EUR',
    description: 'Card verification charge',
    status: TransactionStatus.REJECTED,
    daysAgo: 27,
    decidedAfterMinutes: 4,
    reason: 'Card reported stolen by the issuer',
  },
  {
    amountMinor: 2_100_000n,
    currency: 'XAF',
    description: 'Loan disbursement, application LN-4471',
    status: TransactionStatus.REJECTED,
    daysAgo: 31,
    decidedAfterMinutes: 2_880,
    reason: 'Credit decision reversed after the employment check failed',
  },
];

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * A plausible time of day, derived from the index rather than random, so the
 * seed produces the same timeline shape on every run. Business hours, because
 * a payments queue that fills at 03:00 looks wrong to anybody who has watched
 * one.
 */
function createdAtFor(daysAgo: number, index: number): Date {
  const hour = 8 + ((index * 3) % 10);
  const minute = (index * 17) % 60;
  const base = new Date(Date.now() - daysAgo * DAY_MS);
  base.setHours(hour, minute, (index * 7) % 60, 0);
  return base;
}

/**
 * How many transactions to seed in total, the hand-written ones included.
 *
 * ── WHY THE DEFAULT IS NOT 28 ─────────────────────────────────────────────
 * A dashboard with 28 rows never shows its second page, so pagination, the
 * page-size cap and the search index go to review untested by anyone who
 * merely ran the project. 500 exercises all three on first run and is still
 * seeded in a couple of seconds.
 *
 * Override with SEED_COUNT when a smaller set is easier to reason about.
 */
const SEED_COUNT = Number.parseInt(process.env.SEED_COUNT ?? '500', 10);

/* Fragments that compose into descriptions a Cameroonian payments operator
   would recognise. Generated rather than hand-written past the first 28,
   because the point of the bulk is volume and variety, not prose. */
const BULK_SUBJECTS = [
  'Merchant settlement',
  'Agent float top-up',
  'Customer withdrawal',
  'Mobile money collection',
  'Payroll disbursement',
  'Supplier invoice',
  'Refund request',
  'Commission payout',
  'Airtime purchase',
  'Bill payment, ENEO',
  'Bill payment, Camwater',
  'Savings group contribution',
] as const;

const BULK_PLACES = [
  'Douala',
  'Yaounde',
  'Bafoussam',
  'Buea',
  'Garoua',
  'Bamenda',
  'Limbe',
  'Kribi',
] as const;

/* Weighted so the mix looks like a real queue: most work is already decided,
   a visible minority is still waiting, and rejections are the exception. */
const BULK_STATUS_MIX: readonly TransactionStatus[] = [
  ...Array<TransactionStatus>(6).fill(TransactionStatus.APPROVED),
  ...Array<TransactionStatus>(3).fill(TransactionStatus.PENDING),
  ...Array<TransactionStatus>(1).fill(TransactionStatus.REJECTED),
];

const BULK_CURRENCIES = ['XAF', 'XAF', 'XAF', 'XAF', 'XOF', 'USD', 'EUR'] as const;

const BULK_REJECTIONS = [
  'Beneficiary account could not be verified',
  'Amount exceeds the agent daily limit',
  'Duplicate of an earlier settlement',
  'Supporting document missing',
  'Flagged by compliance for manual review',
] as const;

/**
 * Deterministic pseudo-random, so two runs of the seed produce the same data.
 *
 * `Math.random` would make every run different, which sounds harmless until a
 * screenshot in the README shows figures nobody can reproduce, or a flaky test
 * depends on a row that existed once. A tiny LCG is enough here and keeps the
 * seed dependency-free.
 */
function makeRng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * Pad the hand-written set up to SEED_COUNT.
 *
 * Written with `createMany` rather than a `create` per row: 472 round trips
 * take seconds that a reviewer spends watching a cursor, and nothing here
 * needs the per-row return value. Ids are generated up front precisely so the
 * history rows can reference them in a second `createMany`.
 */
async function seedBulk(from: number, total: number): Promise<number> {
  const wanted = total - from;
  if (wanted <= 0) return 0;

  const rng = makeRng(20261204);
  const transactions: Prisma.TransactionCreateManyInput[] = [];
  const history: Prisma.TransactionStatusHistoryCreateManyInput[] = [];

  for (let index = 0; index < wanted; index += 1) {
    const id = randomUUID();
    const status = BULK_STATUS_MIX[Math.floor(rng() * BULK_STATUS_MIX.length)]!;
    const currency = BULK_CURRENCIES[Math.floor(rng() * BULK_CURRENCIES.length)]!;

    /* Spread over roughly six months, newest last, so the hand-written rows
       stay at the top of the default "newest first" view and a reviewer meets
       the curated descriptions before the generated ones. */
    const daysAgo = 2 + Math.floor(rng() * 180);
    const createdAt = createdAtFor(daysAgo, from + index);

    /* XAF and XOF have no minor unit in practice, so their amounts carry
       their full magnitude and are an order larger than the cent currencies.
       Seeding them identically would hide exactly the formatting bug this
       data exists to catch. */
    const zeroDecimal = currency === 'XAF' || currency === 'XOF';
    const amountMinor = zeroDecimal
      ? BigInt(5_000 + Math.floor(rng() * 9_995_000))
      : BigInt(1_000 + Math.floor(rng() * 4_999_000));

    const subject = BULK_SUBJECTS[Math.floor(rng() * BULK_SUBJECTS.length)]!;
    const place = BULK_PLACES[Math.floor(rng() * BULK_PLACES.length)]!;

    const decided = status !== TransactionStatus.PENDING;
    const decidedAt = decided
      ? new Date(createdAt.getTime() + (5 + Math.floor(rng() * 2_880)) * MINUTE_MS)
      : undefined;

    transactions.push({
      id,
      reference: generateReference(),
      amountMinor,
      currency,
      description: `${subject}, ${place}`,
      status,
      createdAt,
      updatedAt: decidedAt ?? createdAt,
    });

    history.push({
      transactionId: id,
      fromStatus: null,
      toStatus: TransactionStatus.PENDING,
      reason: 'Transaction created',
      createdAt,
    });

    if (decided && decidedAt) {
      history.push({
        transactionId: id,
        fromStatus: TransactionStatus.PENDING,
        toStatus: status,
        reason:
          status === TransactionStatus.REJECTED
            ? BULK_REJECTIONS[Math.floor(rng() * BULK_REJECTIONS.length)]!
            : null,
        createdAt: decidedAt,
      });
    }
  }

  /* Transactions before history, because the FK points that way. */
  await prisma.transaction.createMany({ data: transactions });
  await prisma.transactionStatusHistory.createMany({ data: history });

  return transactions.length;
}

async function main(): Promise<void> {
  /* One statement, so there is no moment at which transactions exist without
     their history. CASCADE is not needed for correctness here because both
     tables are named, but TRUNCATE on a referenced table requires it. */
  await prisma.$executeRaw`TRUNCATE TABLE "transaction_status_history", "transactions" CASCADE`;

  for (const [index, seed] of SEED_TRANSACTIONS.entries()) {
    const createdAt = createdAtFor(seed.daysAgo, index);
    const decided = seed.status !== TransactionStatus.PENDING;

    if (decided && seed.decidedAfterMinutes === undefined) {
      /* A decided transaction with no decision time would produce a history
         row timestamped at creation, which reads as "approved instantly" and
         is the one thing this data is meant to look realistic about. */
      throw new Error(
        `Seed entry ${index} is ${seed.status} but has no decidedAfterMinutes`,
      );
    }

    const decidedAt = decided
      ? new Date(
          createdAt.getTime() + (seed.decidedAfterMinutes ?? 0) * MINUTE_MS,
        )
      : undefined;

    await prisma.transaction.create({
      data: {
        reference: generateReference(),
        amountMinor: seed.amountMinor,
        currency: seed.currency,
        description: seed.description,
        status: seed.status,
        createdAt,
        /* `updatedAt` is `@updatedAt`, so Prisma would stamp it with now().
           Setting it explicitly keeps "last changed" consistent with the
           timeline: a transaction decided three weeks ago should not look like
           it was touched during the seed. */
        updatedAt: decidedAt ?? createdAt,
        statusHistory: {
          create: [
            {
              fromStatus: null,
              toStatus: TransactionStatus.PENDING,
              reason: 'Transaction created',
              createdAt,
            },
            ...(decided && decidedAt
              ? [
                  {
                    fromStatus: TransactionStatus.PENDING,
                    toStatus: seed.status,
                    reason: seed.reason ?? null,
                    createdAt: decidedAt,
                  },
                ]
              : []),
          ],
        },
      },
    });
  }

  const bulk = await seedBulk(SEED_TRANSACTIONS.length, SEED_COUNT);

  const counts = await prisma.transaction.groupBy({
    by: ['status'],
    _count: { _all: true },
  });

  console.log(
    `Seeded ${SEED_TRANSACTIONS.length + bulk} transactions ` +
      `(${SEED_TRANSACTIONS.length} hand-written, ${bulk} generated):`,
  );
  for (const row of counts) {
    console.log(`  ${row.status.padEnd(8)} ${row._count._all}`);
  }
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
