# Transactions frontend

React + TypeScript + Vite client for the transactions API. Dashboard with
search, filtering and pagination; a create form; a detail view; and approve and
reject on the table row itself, each behind a confirmation dialog, so a queue of
pending items can be worked without opening every one.

## Running it

```bash
npm install
cp .env.example .env   # VITE_API_URL, defaults to http://localhost:3000 in dev
npm run dev            # http://localhost:5173, the origin the API allows
```

| Script              | Purpose                          |
| ------------------- | -------------------------------- |
| `npm run dev`       | Dev server on port 5173          |
| `npm run build`     | Typecheck, then production build |
| `npm run typecheck` | `tsc --noEmit`                   |
| `npm run lint`      | ESLint, type aware               |
| `npm run format`    | Prettier                         |

## Structure

```
src/
  api/          wire types and one function per endpoint
  lib/          fetch wrapper, typed errors, money, dates
  queries/      React Query hooks and the key factory
  hooks/        URL backed list state, debounce
  components/   ui/ primitives, transactions/ domain pieces
  pages/        the three routes
```

Pages are data aware, and so is one component: a table row owns its own decision
mutation, which is what keeps one row's in-flight state and one row's error off
every other row.

Data flows one way: `lib/http` owns fetch and turns a non-2xx into a typed
`ApiError`, `api/transactions` owns the routes, `queries/` owns caching, pages
own which state to render. No component calls `fetch` and no component reads
`response.ok`.

## Four decisions worth knowing about

**`amountMinor` is never a number.** It arrives as a string and stays one.
A JSON number above 2^53 is silently rounded, and the corruption only surfaces
in reconciliation. Formatting is string arithmetic with `BigInt` grouping
(`src/lib/money.ts`), and the form converts major units to minor by moving the
decimal point rather than multiplying by 100.

**Currency decimals are per currency.** XAF and XOF are zero decimal, so 1000
XAF is 1000, not 10.00. USD, EUR and NGN are two decimal.

**409 is a feature.** Approving something another reviewer just decided is a
real race. The mutation shows the server's message inline, beside the row or in
the detail panel rather than as a page banner, and invalidates the transaction,
so the status, the timeline and the available actions repaint with the decision
that actually won. Both surfaces take decisions through one hook,
`queries/useDecision`, so there is a single path from a click to the API.

**The server owns the state machine.** Every transaction carries
`allowedTransitions`, and the row and the detail panel both read that rather
than testing for `PENDING` themselves.

One assumption: the contract names a `sort` parameter but not its vocabulary.
The order control sends `createdAt:desc` or `createdAt:asc` and sends nothing at
all by default, so the first load always uses the server's own ordering.
