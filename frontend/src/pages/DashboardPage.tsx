import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { toStatsQuery, type TransactionStatsQuery } from '../api/types';
import { TableSkeleton } from '../components/transactions/TableSkeleton';
import {
  TransactionFilters,
  type StatusCounts,
} from '../components/transactions/TransactionFilters';
import { TransactionStatsStrip } from '../components/transactions/TransactionStatsStrip';
import { TransactionsTable } from '../components/transactions/TransactionsTable';
import { Alert } from '../components/ui/Alert';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { AlertIcon, InboxIcon, SearchIcon } from '../components/ui/icons';
import { PageHeader, PAGE_TITLE_CLASS } from '../components/ui/PageHeader';
import { Pagination } from '../components/ui/Pagination';
import { PANEL_CLASS } from '../components/ui/surfaces';
import { PAGE_SIZE_OPTIONS, useTransactionListParams } from '../hooks/useTransactionListParams';
import { getErrorMessages } from '../lib/errors';
import { useExportTransactions } from '../queries/useExportTransactions';
import { useTransactions } from '../queries/useTransactions';
import { useTransactionStats } from '../queries/useTransactionStats';

/**
 * The only data-aware piece of the list view. It maps URL state onto the query
 * hook and chooses which state to render; the toolbar, table and pagination
 * underneath it know nothing about fetching.
 *
 * The toolbar stays mounted in every state on purpose. Swapping the whole panel
 * out while loading would destroy the search input and take the user's focus
 * and caret with it on the first keystroke.
 */
export function DashboardPage() {
  const {
    query,
    searchInput,
    setSearchInput,
    searchPending,
    setStatus,
    setSort,
    setPage,
    setPageSize,
    clearFilters,
    hasActiveFilters,
  } = useTransactionListParams();

  const list = useTransactions(query);
  const page = list.data;

  /*
   * The strip's filters are derived from the list's, never typed out again.
   * toStatsQuery takes search and status and drops page, pageSize and sort,
   * which the endpoint does not accept and which do not change the set it
   * describes. Memoised on the query object so the key is stable between
   * renders and the two requests move together.
   */
  const statsQuery = useMemo(() => toStatsQuery(query), [query]);
  const stats = useTransactionStats(statsQuery);

  /*
   * A second reading of the same endpoint, for the counts on the status
   * segments, and it exists because of what the first one correctly does not
   * say. Ask for stats with status=PENDING and the server returns
   * APPROVED: 0 and REJECTED: 0, which is the truth about that set and a lie
   * on a filter control: the moment a reviewer opened the pending queue the
   * toolbar would read "Approved 0, Rejected 0" and tell them the rest of the
   * queue had vanished.
   *
   * So the segments are counted over the search alone. The status is dropped
   * rather than forwarded, which also means that with no status set this is
   * the identical query key to the one above: the same cache entry, no second
   * request, and no way for the band and the segments to disagree. Only a
   * reviewer standing inside a status filter pays for an extra fetch, and
   * what they get for it is a toolbar that still tells them what leaving it
   * would show.
   */
  const segmentQuery = useMemo<TransactionStatsQuery>(
    () => ({ search: query.search, status: null }),
    [query.search],
  );
  const segmentStats = useTransactionStats(segmentQuery);
  const counts = useMemo<StatusCounts | undefined>(() => {
    const byStatus = segmentStats.data?.countsByStatus;
    if (byStatus === undefined) return undefined;
    // "All" is the sum of the three statuses, not a fourth figure from the
    // server. Summing counts of transactions is sound arithmetic; summing
    // their amounts across currencies is the thing this app refuses to do.
    return { all: byStatus.PENDING + byStatus.APPROVED + byStatus.REJECTED, byStatus };
  }, [segmentStats.data]);

  /*
   * The CSV export, driven by the SAME query object the summary band is,
   * which is what makes "what downloads is what you are looking at" true by
   * construction rather than by two call sites agreeing. Paging is not part
   * of it: the export is of the filtered set, not of the page on screen.
   */
  const exportCsv = useExportTransactions();

  /*
   * A failed export is a statement about the filters that were in effect when
   * it failed. Change them and the message is describing a set that is no
   * longer on screen, so it leaves with them. `mutate` already clears the
   * error on the next attempt; this covers the reviewer who reads the
   * message, changes the filter and never presses the button again.
   */
  const resetExport = exportCsv.reset;
  useEffect(() => {
    resetExport();
  }, [statsQuery, resetExport]);

  // "Nothing matched this filter" and "nothing has ever been created" are
  // different problems with different next actions, so they are told apart by
  // whether a filter is actually in the request. searchInput is excluded
  // deliberately: mid-debounce it has not been applied yet.
  const hasServerFilters = query.search !== '' || query.status !== null;

  const liveMessage = list.isPending
    ? 'Loading transactions'
    : list.isError
      ? 'Could not load transactions'
      : `${page?.meta.total ?? 0} transactions found`;

  return (
    <div>
      {/*
       * Masthead, rule, summary band, rule, records. Three blocks separated
       * by hairlines rather than three boxes stacked on a canvas, which is
       * what gives the page its console reading: the eye runs down a ruled
       * sheet instead of hopping between rectangles. The figures get no
       * surface of their own, so the only white on the page is under the
       * records, where the density earns it.
       */}
      {/*
       * No lead sentence here, deliberately, where the other two routes have
       * one. "Search the queue, open a transaction and record a decision" was
       * describing a search box, a table of links and a pair of buttons that
       * are all visible underneath it. It cost 30px of the vertical budget on
       * a page whose job is to show as many of 126 pending transactions as it
       * can, and a reviewer who needs that sentence is not the user. The
       * create form and the detail page keep theirs, because both say
       * something the screen does not: where the reference comes from, and
       * what happens after the decision.
       */}
      <PageHeader
        title={<h2 className={PAGE_TITLE_CLASS}>Transactions</h2>}
        actions={
          <Link to="/transactions/new">
            <Button>New transaction</Button>
          </Link>
        }
      />

      {/*
       * A sibling of the masthead rather than a child of it, so the band is
       * bounded by a rule above AND a rule below and reads as its own course
       * in the page. It reserves its own height, so the records do not move
       * when the figures land.
       */}
      <TransactionStatsStrip
        stats={stats.data}
        isError={stats.isError}
        errorMessages={stats.error === null ? [] : getErrorMessages(stats.error)}
        onRetry={() => void stats.refetch()}
        isFetching={stats.isFetching}
        // The same flag the table uses for the same reason, so the band and
        // the rows are never one of them current and the other one behind.
        stale={stats.isPlaceholderData || list.isPlaceholderData}
      />

      <section
        aria-labelledby="transactions-heading"
        /*
         * No `overflow-hidden`. An overflow container is a scrollport, and a
         * scrollport captures `position: sticky` inside it: with it on, the
         * table's column headings would stick to a box that never scrolls,
         * which is the same as not sticking at all.
         *
         * A sheet, not a card: the records run the full measure between two
         * hairlines, with no radius and no shadow. The white ground is still
         * earned, because a few hundred rows of figures need a surface quiet
         * enough to read them off.
         *
         * A bounded panel rather than a full-bleed sheet: the chosen mockup
         * frames the whole data region, toolbar and pagination included, and
         * the frame is what stops a long table dissolving into the page. The
         * summary band above stays on the canvas, so the page still reads as
         * figures first and then one object holding the queue.
         *
         * `overflow-clip` so the square corners of the toolbar and the
         * pagination bar are cut to the radius. `clip` rather than `hidden`:
         * `hidden` establishes a scroll container, and `position: sticky`
         * then resolves against that container rather than the viewport.
         * The sticky element here is the `th`, pinned at `top: 61px` under
         * the app header, and it is verified to still pin at 61 after
         * scrolling with `clip` in place.
         */
        className={`${PANEL_CLASS} mt-5 overflow-clip`}
      >
        <h3 id="transactions-heading" className="sr-only">
          Transaction list
        </h3>

        <TransactionFilters
          searchInput={searchInput}
          onSearchInputChange={setSearchInput}
          status={query.status}
          onStatusChange={setStatus}
          sort={query.sort}
          onSortChange={setSort}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
          searchPending={searchPending}
          counts={counts}
          // Rows actually rendered, not the page size: the last page of a
          // filtered set is short, and "20 of 143" above three rows would be
          // the one number on the page that is wrong.
          rowsShown={page?.data.length}
          rowsTotal={page?.meta.total}
          onExport={() => exportCsv.mutate(statsQuery)}
          exporting={exportCsv.isPending}
          /*
           * Nothing to export until the page knows what the filtered set is,
           * and nothing worth exporting when it is empty: a header-only CSV
           * is a file that looks like a failed export and is not one.
           */
          canExport={page !== undefined && page.meta.total > 0}
        />

        {/* One live region for the whole list, so a state change is announced
            once rather than once per row. */}
        <p className="sr-only" role="status" aria-live="polite">
          {liveMessage}
        </p>

        {/*
         * The export's own outcome, directly under the control that caused
         * it. A download is the one action in this app whose result appears
         * outside the page, in the browser's own chrome, so a failure that
         * only logged to the console would read as the button doing nothing
         * at all.
         *
         * Mounted before it has anything to say, so a result changes the text
         * of a live region rather than inserting one.
         */}
        <p className="sr-only" role="status" aria-live="polite">
          {exportCsv.isPending
            ? 'Preparing the export'
            : exportCsv.isSuccess
              ? exportCsv.data.rowCount === null
                ? 'Export downloaded'
                : `Export downloaded, ${exportCsv.data.rowCount} transactions`
              : ''}
        </p>

        {exportCsv.isError ? (
          <div className="border-line border-b p-3">
            <Alert
              tone="error"
              title="Could not export these transactions"
              messages={getErrorMessages(exportCsv.error)}
            >
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportCsv.mutate(statsQuery)}
                  loading={exportCsv.isPending}
                >
                  Try again
                </Button>
                <Button variant="ghost" size="sm" onClick={() => exportCsv.reset()}>
                  Dismiss
                </Button>
              </div>
            </Alert>
          </div>
        ) : null}

        {page === undefined ? (
          list.isError ? (
            <EmptyState
              icon={AlertIcon}
              title="Could not load transactions"
              description={getErrorMessages(list.error).join(' ')}
              action={
                <Button
                  variant="secondary"
                  onClick={() => void list.refetch()}
                  loading={list.isFetching}
                >
                  Try again
                </Button>
              }
            />
          ) : (
            <TableSkeleton />
          )
        ) : (
          <>
            {/* A failed refetch while rows are already on screen: keep the
                rows and say so above them. Blanking a working table over a
                transient error would be worse than the error. */}
            {list.isError ? (
              <div className="border-line border-b p-3">
                <Alert
                  tone="warning"
                  title="Could not refresh this list, showing the last loaded result"
                  messages={getErrorMessages(list.error)}
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void list.refetch()}
                    loading={list.isFetching}
                  >
                    Try again
                  </Button>
                </Alert>
              </div>
            ) : null}

            {page.data.length === 0 ? (
              hasServerFilters ? (
                <EmptyState
                  icon={SearchIcon}
                  title="No transactions match these filters"
                  description="Nothing matches the current search or status. Widen the filters to see more."
                  action={
                    <Button variant="secondary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={InboxIcon}
                  title="No transactions yet"
                  description="Once a transaction is created it appears here for review."
                  action={
                    <Link to="/transactions/new">
                      <Button>Create the first transaction</Button>
                    </Link>
                  }
                />
              )
            ) : (
              <>
                <TransactionsTable
                  transactions={page.data}
                  // Dim rather than unmount while the next page loads: the rows
                  // on screen are still true, they are one request behind.
                  stale={list.isPlaceholderData}
                />
                <Pagination
                  meta={page.meta}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  busy={list.isFetching}
                />
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
