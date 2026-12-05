# Ejara Transactions

A transaction management service with an auditable, concurrency-safe approval
lifecycle: a NestJS + Prisma + Postgres API, and a React dashboard for working
the review queue.

A transaction is created `PENDING`. It is then approved or rejected exactly
once. Every status change writes an immutable history row in the same database
transaction as the change itself, so the decision on any transaction can always
be explained after the fact.

## Running it from a fresh clone

Postgres runs in Docker. Both apps run on the host, so hot reload and a
debugger work without rebuilding an image.

```bash
# 1. Postgres on host port 5433 (deliberately not 5432, so it cannot clash
#    with a Postgres already installed locally). Returns when pg_isready passes.
docker compose up -d --wait

# 2. Backend, on http://localhost:3000
cd backend
npm install
cp .env.example .env
npm run db:migrate      # prisma migrate dev: applies the migration and generates the client
npm run db:seed         # ~500 transactions. migrate dev already ran this on a fresh database
npm start               # or npm run start:dev for watch mode

# 3. Frontend, on http://localhost:5173, in a second terminal
cd ../frontend
npm install
cp .env.example .env
npm run dev
```

`package-lock.json` is committed for both apps, so `npm` is the expected package
manager.

| Service       | URL                               |
| ------------- | --------------------------------- |
| Dashboard     | http://localhost:5173             |
| API           | http://localhost:3000/api         |
| OpenAPI UI    | http://localhost:3000/api/docs    |
| Health        | http://localhost:3000/health      |
| Postgres      | `localhost:5433`, user/password/db all `ejara` |

The seed truncates the two tables before writing. It refuses to run unless
`DATABASE_URL` points at a local host. `npm run db:reset` drops, re-migrates and
re-seeds.

## Environment variables

Both apps ship a `.env.example` that is the authoritative list. Copy it to
`.env`; nothing else is required.

### `backend/.env`

| Variable       | Default in `.env.example`                                                   | Notes |
| -------------- | --------------------------------------------------------------------------- | ----- |
| `DATABASE_URL` | `postgresql://ejara:ejara@localhost:5433/ejara_transactions?schema=public`   | Required. The process refuses to boot without it rather than failing on the first request. |
| `PORT`         | `3000`                                                                      | |
| `CORS_ORIGIN`  | `http://localhost:5173`                                                     | Required, comma-separated. There is no permissive default: `origin: true` reflects any Origin back and is invisible until a security review. |
| `NODE_ENV`     | `development`                                                               | Anything but `production` returns the real message on a 5xx. In production the exception filter returns a generic sentence and logs the detail. |
| `SEED_COUNT`   | not in `.env.example`; the seed defaults to `500`                           | Seed script only. |

### `frontend/.env`

| Variable       | Default                 | Notes |
| -------------- | ----------------------- | ----- |
| `VITE_API_URL` | `http://localhost:3000` in dev | Origin only, no trailing path. The client appends `/api`. Optional in a build: when it is unset the app calls its own origin, which is what the deployed setup relies on. |

The Vite dev server is pinned to 5173 with `strictPort`, because the backend
allow-lists exactly that origin and a silent hop to 5174 would break CORS.

CORS also exposes two response headers, `Content-Disposition` and
`X-Transaction-Count`. A cross-origin `fetch` cannot read any header that is not
exposed, and the CSV export needs both: one to name the saved file, one to tell
a complete download from a truncated one.

## API

All routes are under `/api` except the health probe.

| Method  | Path                            | Purpose |
| ------- | ------------------------------- | ------- |
| `POST`  | `/api/transactions`             | Create. Starts `PENDING`; `reference` and `status` are server-owned and rejected in the body. `amountMinor` is accepted as a string or a JSON number. Optional `Idempotency-Key` header. |
| `GET`   | `/api/transactions`             | Paginated list. `page`, `pageSize` (max 100, default 20), `status`, `search` (reference or description, case-insensitive), `sort` (`createdAt` or `amountMinor`, asc or desc). |
| `GET`   | `/api/transactions/stats`       | Counts per status, pending value per currency, and the creation time of the oldest pending transaction. Takes the same `status` and `search` filters as the list. |
| `GET`   | `/api/transactions/export`      | CSV of the whole filtered set, streamed. Same `status` and `search` filters as the list. `page`, `pageSize` and `sort` are rejected, not ignored. 400 above 50,000 rows. |
| `GET`   | `/api/transactions/:id`         | One transaction with its full status history, oldest first. |
| `PATCH` | `/api/transactions/:id/approve` | 200, 404 if unknown, 409 if no longer pending. Optional `reason`. |
| `PATCH` | `/api/transactions/:id/reject`  | Same contract. |
| `GET`   | `/health`                       | 200 only if `SELECT 1` succeeds, 503 otherwise. Outside the `/api` prefix, so the probe URL is conventional. |

Every response carries `allowedTransitions`, so the UI asks the server what is
possible instead of inferring it from `status`.

`stats` and `export` are declared above `GET /:id` in the controller. Nest
matches in declaration order, so `:id` first would capture "stats" and "export"
as ids and answer 400 for a path that looks correct. The end-to-end suite
asserts both literal paths resolve.

## Key decisions and trade-offs

### Money is an integer in minor units, in a `BIGINT` column, serialised as a string

Minor units means the smallest unit of the currency, so `1500` is 15.00 in USD.

Floats cannot represent 0.1, and the drift is invisible per row and material
across a ledger. That leaves `NUMERIC` or integer minor units. Minor units are
exact, cheaper to index and compare, and they remove the "how many decimal
places" question from every API boundary. `BIGINT` because a 32-bit integer
stops near 2.1 billion, which in XAF is a realistic amount.

The cost is at the JSON boundary. JSON has no BigInt, and a JSON number is a
double that rounds silently above 2^53, so `amountMinor` is a decimal **string**
in every response. The corruption a number would cause does not throw. It
surfaces in a reconciliation months later. This matters most on the aggregate in
`/stats`, where a sum can exceed 2^53 even though each single amount is capped
below the `BIGINT` maximum.

`POST /api/transactions` accepts both forms, and that is deliberate. The
response emits a string, so an API that refuses the string cannot round-trip its
own data, and reading a transaction then sending it back is the first thing a
client does. The string is validated as text, digits only, no sign, no decimal
point, no exponent, no radix prefix, and then parsed with `BigInt`. Nothing in
the path calls `Number()`. A JSON number is accepted too, because `150000` is
what someone writes by hand, but only up to `Number.MAX_SAFE_INTEGER`. Above
that the value was already rounded to the nearest double by `JSON.parse` before
this process saw it, so it is rejected with a message naming the string form.
The upper bound on both forms is the maximum of the `BIGINT` column,
9223372036854775807.

The conversion is an explicit mapper rather than a patched `BigInt.prototype.toJSON`
or a response-walking interceptor. Both of those work and both act at a
distance, and the interceptor also leaves the declared response type lying about
the wire format. The trade-off is a few lines per field, plus clients having to
convert.

XAF and XOF have no minor unit in circulation, so `150000 XAF` is one hundred and
fifty thousand francs while `150000 EUR` is 1,500.00. The frontend formatter
holds the exponent per currency and does the decimal shift as string work, then
groups through `Intl.NumberFormat` with a `BigInt`, so there is no float step
anywhere in the path.

### The status lifecycle is a lookup table, and both decided states are terminal

`ALLOWED_TRANSITIONS` is a map from status to the statuses that may follow. The
alternative, an `if` in the approve handler and another in the reject handler,
duplicates a rule that belongs to the lifecycle rather than to either endpoint,
and the two drift. As data it is readable, exhaustively testable, and the single
artefact to edit when the lifecycle grows.

`APPROVED` and `REJECTED` both allow nothing. Reversing an approval is a real
business need, but by then money has usually moved, so the correct shape is a
compensating entry that is itself auditable. Allowing `APPROVED -> REJECTED`
would flip a status back and destroy the record that the approval ever happened.
The cost is that there is no reversal in this API at all. That is deliberately a
feature to be designed, not a status edit.

### Decisions are a conditional update, not a read then a write

The guard lives in the `WHERE` clause. `updateMany` with `{ id, status: PENDING }`
compiles to one statement:

```sql
UPDATE transactions SET status = $1 WHERE id = $2 AND status = 'PENDING';
```

`count === 0` means somebody else won, which becomes a 409. `count === 1` means
this caller owns the decision. The database decides who wins, because the status
is part of the `WHERE`.

The obvious version reads the row, checks the status in JavaScript, then writes.
Between the read and the write sits a network round trip. Two reviewers
double-clicking Approve, or one client retrying a request it believes timed out,
both read `PENDING`, both pass the check, both write. The transaction is decided
twice, two history rows claim to be the decision, and a disbursement hanging off
approval fires twice. Wrapping it in a database transaction does not help.
Postgres defaults to READ COMMITTED, where both reads still see `PENDING`. Under
REPEATABLE READ the second update aborts with a serialization failure, which is a
500 unless every caller retries.

With the guard in the statement there is no window, because the check and the
write are the same statement. Postgres holds the row lock, the second copy
blocks, and on commit it re-evaluates its `WHERE` against the committed row,
finds a terminal status and matches nothing.

The state machine is still consulted, because `count === 0` is not a diagnosis.
It does not say whether the row is missing (404) or already decided (409). The
re-read happens inside the same transaction, and the machine turns the answer
into a sentence a human can act on. The history row is written in that same
transaction too, so a status change and the record explaining it are
all-or-nothing.

**The test that proves it** is in `backend/src/transactions/transactions.service.spec.ts`,
under "two decisions racing the same pending transaction". It runs against the
real Postgres rather than a mock. A mocked `updateMany` returns whatever the test
told it to, so it would pass against the broken read-then-write version too.
There are three cases:

1. An approve and a reject started together. Exactly one promise fulfils, the
   other rejects with a `ConflictException`, the stored row matches the winner,
   and the history has exactly two rows with exactly one leaving `PENDING`. The
   comment records that this case was measured against a deliberately broken
   read-then-write `decide` and passed anyway, five runs out of five, because
   connection acquisition tends to serialise two calls started in the same tick.
   It is kept for its end-state assertions, not as the proof.
2. The deterministic version, which is the proof. A transaction is held open
   with the row already rejected and not yet committed, so the service's approve
   parks on the row lock inside Postgres instead of racing in JavaScript.
   Releasing the holder commits. The parked `UPDATE` wakes, re-reads under READ
   COMMITTED, sees `REJECTED` where it required `PENDING`, and matches nothing.
   The approve rejects with a 409, the committed rejection stands, and the
   history still has two rows. A read-then-write implementation fails this every
   time rather than occasionally: its `SELECT` does not block on an uncommitted
   write, so it reads the stale `PENDING` and then overwrites the committed
   decision.
3. Eight decisions on one transaction at the same time. One fulfils, seven raise
   409 (never a 500, which would mean a lock timeout or serialization failure
   surfacing raw), and the history row count is 2.

### Status history is an append-only table

A status column answers "what is it now". Money operations get asked "who moved
it, when, and on what grounds", by a customer, an auditor, or the engineer
working out how a transaction ended up approved twice. An overwritten column
cannot answer that, and neither can `updatedAt`.

Creation is modelled as history too, with `fromStatus: null`, so the timeline has
no gap at its start. Nothing in the codebase updates or deletes a row, which is
what makes the table evidence rather than a cache. The cost is a second write per
change and a table that only grows.

One limitation is written down rather than discovered later. `createdAt` is
`TIMESTAMP(3)`, so two rows in the same millisecond tie, and the timeline sorts
by `createdAt` then `fromStatus NULLS FIRST` to break it. That is a total order
only because the lifecycle caps a transaction at two history rows. A third step
would need a monotonic sequence column.

### The CSV export streams, and refuses rather than truncates

`GET /api/transactions/export` takes the same `search` and `status` as the list,
through the same `buildTransactionWhere`, so the file and the screen cannot
disagree about which rows they describe. Pagination is not honoured, and `page`,
`pageSize` and `sort` are 400s rather than silent no-ops: a caller that sent
`page=2` believes it got the second page.

Five decisions in it are worth stating.

**Two amount columns.** `amount_minor` is the exact integer from the column, with
no separator and no decimal point. It is the authoritative one, and the column a
script or a re-import reads. `amount` is the same money with the currency's
exponent applied, for the person reading the sheet. One column called `amount`
holding `1500` is ambiguous between 1500 XAF and 15.00 USD, and whoever guesses
wrong has made a 100x error in a reconciliation. The honest cost: Excel parses a
numeric cell as a double, so a 19-digit `amount_minor` displays as 9.22E+18. The
bytes in the file stay exact, which is what a machine reading it back needs, and
a reviewer who wants to see the whole integer imports that column as Text.
Corrupting the authoritative column so it looks right in one program is not a
trade worth making in a money file.

**Formula injection is neutralised.** Excel, LibreOffice and Google Sheets treat
a cell starting with `=`, `+`, `-` or `@` as a formula. `description` is free text
from whoever created the transaction, so `=HYPERLINK(...)` or `=cmd|'/c calc'!A1`
in that field is code that runs on the workstation of the person whose job is to
open this file. Tab and carriage return are in the list too, because a
spreadsheet strips a leading one before classifying the cell. Every text field
that begins with one of those six characters gets an apostrophe in front of it.
That is the spreadsheet's own text marker, so the cell shows the original string
and nothing evaluates, and in a plain-text reader the apostrophe is visible. A
visible change beats an invisible one on a record someone reconciles against a
bank statement, which is why a leading space or tab was rejected, and `="..."`
was rejected because no cell in this file is ever a formula. The numeric columns
are not guarded, so a negative amount stays a number a `SUM()` can add.

**A UTF-8 BOM leads the file.** Without it, Excel on Windows reads the bytes in
the system code page rather than as UTF-8, and "Yaoundé" arrives as "YaoundÃ©".
In a francophone market that is most of the names in the file. The
`charset=utf-8` in `Content-Type` does not help, because by the time Excel opens
the file it is bytes on disk and the header is gone. The cost is that a naive
reader comparing the first header cell to `id` sees `﻿id`. Rows are
terminated with CRLF, per RFC 4180.

**It streams in batches over a keyset walk, not OFFSET.** A keyset walk asks for
"the rows after this one in the sort order", here `(createdAt, id)` descending,
and `id` is in the key because `TIMESTAMP(3)` ties are ordinary. With OFFSET,
one insert between batch 3 and batch 4 shifts every later row by one position,
so a row is skipped or written twice, and neither is visible in the file. Rows
are read 500 at a time and each batch is one write, so peak memory is one batch
rather than the whole file. The controller awaits each write, which pushes
backpressure back to the database reads instead of letting a slow client fill
the heap. Above 50,000 rows the endpoint answers 400 naming the count and the
cap, checked before a single byte is written. Truncating would hand over a file
that looks complete, and a reconciliation run against it would reach the wrong
answer with no way to notice. `X-Transaction-Count` carries the expected number
of data rows, because a truncated CSV is still valid CSV. If a write fails after
the headers have gone out, the connection is destroyed rather than ended, so the
download fails visibly instead of saving short.

**`created_at_wat` sits beside the ISO column.** This file is read next to a
Cameroonian bank statement, and that statement is in West Africa Time. A
transaction created at 00:30 WAT is 23:30 the previous day in UTC, so a reviewer
matching on date alone against a UTC-only column concludes the two systems
disagree about which day the money moved. The zone is in the column name,
because an unlabelled local time is how two people read one file and get
different answers. WAT is a fixed UTC+1 constant rather than a time zone lookup:
Africa/Douala has observed no daylight saving since 1912, and formatting through
a locale is where a date picks up a spelling two readers disagree about.

The filename carries the date, the status or `all`, and a slug of the search
term, so several exports in one Downloads folder are tellable apart. The search
term is user input going into a response header, so the slug is an allow-list of
`[a-z0-9]` runs joined by hyphens and truncated. Escaping the characters known
to be dangerous means keeping that list correct forever; keeping only what is
known to be safe does not. Responses are `Cache-Control: no-store`, because a
filtered extract of financial records is exactly what a shared proxy must not
keep.

### Pagination is offset-based

`skip`/`take` plus a `COUNT(*)`. It gives numbered pages, a last page, and a
total, which is what a review dashboard's pagination control needs.

Two details make it correct rather than just working:

- **Both queries run in one `REPEATABLE READ` transaction.** One transaction is
  not enough by itself. Under READ COMMITTED, the default, each statement takes
  its own snapshot, so the count could include a row the page query never saw.
  REPEATABLE READ keeps one snapshot for the whole transaction. It is read-only,
  so it can never hit a serialization failure and needs no retry.
- **Every sort ends in `id`.** Offset pagination needs a total order. Amounts
  tie all the time, and Postgres may return tied rows in a different order on
  each query, which shows one row on two pages and hides another. The primary
  key as the last sort key removes that.

Where it breaks is not subtle. `OFFSET 480000` makes Postgres walk and discard
those rows before returning any, and the `COUNT(*)` runs on every single
request. Keyset pagination is the fix at that scale, and it is already supported
by the composite indexes on `(status, createdAt DESC)` and `(createdAt DESC)`.
The export already uses it, for correctness rather than for speed. The cost of
switching the list is losing numbered pages and the total, because you can no
longer jump to page 240. For a queue of this size, numbered pages are worth more
than the latency, so offset is a trade-off taken consciously, not an oversight.

The free-text `search` has the same shape of honesty. `mode: 'insensitive'`
compiles to `ILIKE '%term%'`, which no btree index can serve, so it is a
sequential scan. `pg_trgm` with a GIN index is the next step once the table is
large. Guessing between that and a `tsvector` now would be premature.

### Stats are computed per currency and never summed across them

There is no such thing as the total pending value of a mixed-currency queue.
Adding 50,000 XAF to 200 USD produces a figure that is wrong in XAF, wrong in
USD and wrong in every other currency, and it renders as a plausible number,
which is what makes it dangerous. So `pendingByCurrency` is an array of one
figure per currency, and the response shape makes the mistake unrepresentable
rather than merely discouraged. Converting to a single reporting currency is
defensible but needs an FX rate with a source and a timestamp, which is a
feature and not a summary endpoint's business.

The counts are row counts, which are meaningful to add across currencies, and
they include every status at zero so a client can tell "none rejected" from "the
field stopped being sent". It is one `GROUP BY status, currency` query rather
than three aggregates: three round trips can disagree with each other under
concurrent writes, and one statement cannot. The fold in JavaScript is bounded at
15 rows by the enum and the currency allow-list.

### Status is a Postgres enum, not a validated string

Validation in the API protects the API. The enum protects the data: a row
carrying a status this system has never heard of cannot exist, whatever writes
it, including a migration, a second service added later, or a support query typed
into psql at 2am. The cost is that adding a state is a migration rather than a
code change, which for a lifecycle that changes rarely is the right direction.

Currency is a `CHAR(3)` with an application-level allow-list of five codes
instead, because that list is a payments team's sign-off and changes more often
than the lifecycle does.

## The dashboard

What is worth knowing before clicking around.

A summary band above the table reads how many are waiting, how much is waiting
per currency, and how long the oldest pending transaction has been there. It is
driven by `GET /api/transactions/stats` with the same two filters as the list,
derived once, so the band and the table are two readings of one set. Per-currency
totals are listed, never added together, for the reason given above.

Approve and reject are on the row itself, each behind a confirmation dialog, so
a reviewer can work the queue without opening every transaction. A 409 from
someone else's decision is shown as what it is, not as a failure. Search,
status, sort, page and page size all live in the URL, so a filtered view can be
shared or reloaded. Pagination is numbered, with a constant number of slots so
the control does not resize as the cursor moves. Hovering or focusing a row
reveals the full description and how long the row has been waiting; the decision
reason is deliberately absent, because it is only on the detail payload and
fetching it per hovered row would be an N+1 bought with the user's latency.
Identifiers on the detail page have copy buttons. Below 1280px the table becomes
cards, and both layouts share one hook for the decision, the dialog and the 409
handling, so the narrow version cannot drift into a second implementation of
approving a payment.

### The database enforces its own rules

The API validates every input, but that only protects the API. A backfill
script or a second service writes straight to the table. So the rules that
define a valid row also live in Postgres:

| Rule | Enforced by |
| ---- | ----------- |
| Status is one of three values | Postgres enum |
| Reference is unique | Unique index. A collision on create is retried with a new reference, and the test forces a real one |
| Amount is greater than zero | `CHECK ("amountMinor" > 0)` |
| Currency looks like an ISO 4217 code | `CHAR(3)` plus `CHECK (currency ~ '^[A-Z]{3}$')` |
| History belongs to a real transaction | Foreign key |

The currency check is the shape only. Which currencies are accepted is the
API's allow-list, because that is a product decision that should not need a
migration. The two CHECKs are in a hand-written migration, since Prisma's
schema language cannot express them.

What is still convention and not constraint: history rows are never updated or
deleted by this code, but nothing stops a superuser. Revoking UPDATE and DELETE
on that table from the application role is the production answer.

## What I would add with more time

**Authentication, and the identity the audit trail is missing.** This is the
largest gap. The history table records what changed, when, and why, but not
**who**, because there is no identity in the system to record. That makes
four-eyes approval (the approver must not be the creator) unenforceable: the
rule needs an actor on the transaction and an actor on the decision to compare.
I would add authentication first, put `actorId` on both the transaction and the
history row, and only then add the approval policy, because a policy without
identity is decoration.

**Durable idempotency.** The current store is an in-memory `Map` with a TTL. It
makes the common retry safe and nothing more: it does not survive a restart, it
is not shared between two instances behind a load balancer, it does not close the
in-flight duplicate window (the key is recorded only after the insert commits),
and it re-reads the row rather than replaying the original response body. The
replacement is a table keyed on the idempotency key with a request-body hash, a
state, the stored response and an expiry, with the key inserted in the same
database transaction as the row it creates, so a unique constraint rather than a
cache serialises duplicates. The limitations are enumerated in
`backend/src/transactions/idempotency.store.ts`, and one of them is asserted by a
test, so none of it is a surprise.

**Rate limiting.** There is none. The list, search and export endpoints are
unauthenticated and `ILIKE '%term%'` is a sequential scan, so a single bored
caller in a loop is enough to hurt. Per-IP and per-key limits at the edge.

**Keyset pagination on the list**, as described above, once the table is large
enough for the offset walk and the per-request `COUNT(*)` to show up in the
latency.

**A background job for large exports.** The 50,000-row cap is the right answer
for a synchronous download and the wrong answer for a year-end extract. That
wants a job that produces the file and a link to it, which is a different
endpoint with a different shape.

**Richer search.** Searching reference and description by substring is the
minimum. A reviewer actually wants amount ranges, a date window, currency, and
reference prefix matching. The amount range is the interesting one, because it
has to be expressed in minor units to stay exact.

**Soft deletes.** There is no delete endpoint at all, which is the right default
for money: a transaction that should not have existed is rejected, and the row
stays as the record. If deletion were ever required it would be a `deletedAt`
column filtered in the one shared WHERE builder, never a real `DELETE`, because
the history rows hang off the transaction.

**Frontend component tests.** The pure logic is covered (see below). The
components that call it are not, and a reviewer should know that is where the
coverage stops.

## The deployed demo

The frontend is a static build on Vercel. The API and Postgres run on a small
VPS behind nginx, under pm2.

The two are stitched together on one origin: Vercel rewrites `/api/*` and
`/health` to the API host, so the browser only ever talks to the Vercel origin
and the API has no public hostname of its own.

That is one decision doing several jobs at once:

- **No mixed content.** The page is HTTPS. A browser refuses to call an HTTP
  API from an HTTPS page, so a split-origin setup would need a certificate on
  the API host. Proxying means the only TLS termination is Vercel's.
- **No CORS on the hot path.** Same origin, so no preflight before every
  `POST` and `PATCH`, and no exposed-header list to keep in step with the
  export. `CORS_ORIGIN` is still required and still set, because it is what
  protects the API if it is ever called from somewhere else.
- **No API origin baked into the bundle.** Vite inlines env vars at build
  time, so a hardcoded API origin means a rebuild whenever the API moves. The
  deployed bundle resolves the origin at runtime from `window.location`.

The cost, stated plainly: the Vercel-to-VPS hop is plain HTTP over the public
internet. That is acceptable for a demo holding seed data and would not be
acceptable for real transactions, where the API would sit behind its own
certificate and this rewrite would point at `https://`.

The deployed database is seeded with the same 500 rows as a local run, and the
demo is read-mostly by convention rather than by enforcement: approvals and
rejections are real writes, so the dataset drifts as people click. Reseeding is
a single command on the box.

## Testing

```bash
cd backend
npm test          # vitest, *.spec.ts: 143 tests
npm run test:e2e  # vitest, *.e2e-spec.ts: 64 tests
npm run lint      # oxlint, type-aware
npm run typecheck # tsc --noEmit

cd ../frontend
npm test          # vitest, *.test.ts: 73 tests
npm run lint      # eslint
npm run typecheck # tsc --noEmit, which npm run build also runs first
```

The backend lints with oxlint and the frontend with ESLint because those are
what the current NestJS and Vite templates ship with. Both format with Prettier.

The backend suites need `docker compose up -d --wait` and a migrated database.
That is deliberate: the central guarantee of this service is a Postgres
row-locking guarantee, and a mocked client cannot have it. Neither suite reads
seeded rows. Each test creates what it needs, tags it with a run-unique marker,
and deletes its own ids afterwards, so running the suites against a populated
local database leaves it intact. The frontend suite needs nothing running.

| Suite                                                      | What it covers |
| ---------------------------------------------------------- | -------------- |
| `src/transactions/transactions.service.spec.ts` (44)       | The lifecycle against the real database: creation starting `PENDING` with a generated reference and a creation history row; the amount surviving the 64-bit boundary as a string and as a `BIGINT` in the column; idempotency-key behaviour including the documented re-read limitation; approve and reject writing history; 409 on a second decision with no extra history row; 404 for unknown ids on both read and decide; the three concurrency cases above; list pagination, search, status filtering and sorting; stats, including a pending total above 2^53 returned exactly, zero-filled statuses, the oldest pending timestamp, and that stats and list agree on what the filters select; and the export, including that it matches the list for the same query, ignores pagination, emits every row exactly once across batch boundaries (driven with a batch size of one), writes one BOM and one header however many batches there are, and refuses at one row over the cap while allowing exactly the cap. |
| `src/transactions/transaction-csv.mapper.spec.ts` (31)     | The CSV itself, without a database: the header naming every column once in order; a description beginning with each of `=`, `+`, `-`, `@`, tab and CR being neutralised while an ordinary one stays byte-identical and the numeric columns stay unguarded; RFC 4180 quoting round-tripped through a parser rather than asserted on escaped bytes; a null description as an empty field and not the word "null"; the two amount columns across exponents, above `Number.MAX_SAFE_INTEGER`, and with an unknown currency leaving `amount` empty; the WAT column landing on a different calendar day from the UTC one and not depending on the server's time zone; and the filename keeping a quote, a CRLF, a path separator, a semicolon and non-ASCII out of the header. |
| `src/transactions/dto/create-transaction.dto.spec.ts` (34) | The amount parser at the DTO boundary: the string form exact above 2^53 and at the column maximum, rejected one unit above it, and rejected for whitespace, signs, decimals, grouping, exponents, radix prefixes, leading zeroes and non-numeric text, each with the message that names the actual mistake; the number form accepted to `Number.MAX_SAFE_INTEGER` and refused above it pointing at the string form; a wrong type producing one message naming both accepted forms; and the currency allow-list refusing lowercase. |
| `src/transactions/domain/transaction-status.machine.spec.ts` (24) | Every `from`/`to` pair in the enum enumerated exhaustively, that `allowedTransitionsFrom` agrees with `canTransition`, that both decided states are terminal, and the wording of each refusal. |
| `src/transactions/domain/reference.spec.ts` (3)            | The prefix and alphabet, that no easily-misread character is ever emitted, and no repeats across a large sample. |
| `test/transactions.e2e-spec.ts` (64)                       | The HTTP layer the service tests cannot see, over real sockets: the `/api` prefix; the validation whitelist rejecting a client-supplied `reference` or `status`; amount validation in both forms, including that the string and the number forms produce the same amount; the currency allow-list including the right code in lowercase; `Idempotency-Key` handling; the page-size cap; unknown and empty query parameters; the export's download headers, BOM and CRLF, accents surviving end to end, a description created through the API being neutralised, agreement with the list for the same query, and pagination parameters refused; `/transactions/stats` and `/transactions/export` resolving as literal paths rather than as `:id`; 400 rather than 500 for a malformed UUID; the approve and reject flows with their 409s; `/health` served outside the prefix and not inside it; and the generated OpenAPI document listing every route and typing `amountMinor` as a string. |

The frontend suite has no jsdom and no React Testing Library, because everything
under test is a pure function and the DOM parts are thin wrappers over them.

| Suite                              | What it covers |
| ---------------------------------- | -------------- |
| `src/lib/money.test.ts` (17)       | The formatter, and the reason the suite exists: an amount above `Number.MAX_SAFE_INTEGER` keeps every digit, a thirty-digit amount formats exactly with grouping and the decimal point in place, and a major-unit amount typed into the form survives a round trip at a magnitude no float holds. Any of those fails if somebody reintroduces a `Number()` conversion. Also XAF and XOF on zero decimals against USD, EUR and NGN on two; grouping applied to the integer part only; a malformed amount throwing rather than rendering `NaN`; and `parseMajorToMinor` rejecting more decimals than the currency has rather than rounding them away. |
| `src/lib/errors.test.ts` (14)      | Turning a server error body into something the UI can show: a single message, an array of them, a body that is not the documented shape, no message at all, and the 404 and 409 guards answering only on their own status. |
| `src/components/ui/pageRange.test.ts` (11) | The pagination control's slot maths: a constant number of slots as the cursor moves through a long range, first and last always offered, no gap standing in for a single page, and clamping for a total below one or a page outside the range. |
| `src/lib/http.test.ts` (10)        | The fetch wrapper: decoding a 2xx, mapping an error body, a non-JSON or empty error body not throwing a parse error, an unreachable server as a `NetworkError`, an abort rethrown unchanged so a cancelled query is not shown as an error, and empty query parameters omitted instead of filtering on an empty string. |
| `src/lib/contentDisposition.test.ts` (9) | Naming the downloaded CSV: the quoted form the export actually sends, the extended percent-encoded form preferred and decoded, fallbacks when it is undecodable, a path reduced to its last segment, control characters stripped, and null when there is nothing usable. |
| `src/lib/serverErrors.test.ts` (6) | Attaching class-validator messages to the field each one names, keeping an unattributable message instead of dropping it, and not matching a longer word that merely starts with a field name. |
| `src/lib/duration.test.ts` (6)     | The "waiting for" phrasing: under a minute without a number, a future timestamp not shown as a negative age, singulars, only the largest unit, and null for an unparseable timestamp so the caller can omit the line. |
