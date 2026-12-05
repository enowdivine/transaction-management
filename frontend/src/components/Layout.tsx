import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiStatusIndicator } from './ApiStatusIndicator';
import { Clock } from './ui/Clock';
import { PendingQueueLink } from './transactions/PendingQueueLink';
import { LogoMark } from './ui/Logo';
import { PAGE_SHELL_CLASS } from './ui/surfaces';

/**
 * The chrome: a 60px hairline header and a single content column. No sidebar,
 * because the app has two destinations, and no hero, because this is a back
 * office where the data is the interface.
 *
 * ── WHAT THE HEADER IS FOR ─────────────────────────────────────────────────
 * It used to carry a nav with "Transactions" and "New". Both were padding. The
 * logo beside them already goes to the transaction list, which is the oldest
 * convention on the web, and "New" was a second control for the "New
 * transaction" button sitting a few pixels below it on the page. Two links to
 * places the user could already reach is a header pretending to be useful.
 *
 * What only the header can say is the number the whole product exists around:
 * how many transactions are waiting for a decision, visible on every route,
 * including the detail page where the list is out of sight. So the nav holds one
 * destination now, and that destination is the pending queue itself: the figure
 * is the link. A reviewer meets the count before anything else, and clicking it
 * puts them in the filtered list that count describes.
 */
export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      {/* Skip link first in the DOM: a keyboard user should not have to tab
          through the nav on every page to reach the table. */}
      <a
        href="#main"
        className="focus:rounded-control focus:bg-surface focus:text-ink focus:shadow-panel sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-30 focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      {/*
       * The header is the only full-bleed surface in the app. It is white
       * against the canvas rather than tinted, so the page below it reads as a
       * sheet sitting under a fixed bar rather than as two stacked greys.
       */}
      <header className="border-line bg-surface/85 sticky top-0 z-20 border-b backdrop-blur">
        <div className={`${PAGE_SHELL_CLASS} flex h-15 items-center justify-between gap-4`}>
          <div className="flex min-w-0 items-center gap-2.5">
            {/* The mark and the wordmark are ONE link, not two. A logo that is
                not clickable fails the oldest convention on the web, and
                splitting it into two adjacent links to the same place just
                makes a keyboard user tab twice to go nowhere new. */}
            <Link
              to="/"
              aria-label="Ejara, go to transactions"
              className="focus-visible:outline-accent rounded-control -mx-1 flex items-center gap-2 px-1 py-1 transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {/* 20px, not the 18 the drawn mark used. A solid shape can
                  afford the extra two pixels without crowding the 13px
                  wordmark beside it, and the mark is the only accent in the
                  header, so it is the one thing that should be unmissable. */}
              <LogoMark className="text-accent size-5 shrink-0" />
              <span className="text-ink text-sm font-semibold tracking-tight">Ejara</span>
            </Link>
            <span className="border-line hidden h-4 border-l sm:block" aria-hidden="true" />
            {/*
             * Stays an h1: it names the page, where the link names the site.
             * On a phone it goes sr-only rather than away, because the header
             * has room for the wordmark, the pending count and the API state
             * and not for a fourth thing, and deleting the document's only h1
             * to win 120px would be a worse trade than hiding it.
             */}
            <h1 className="text-ink-muted truncate text-sm sm:not-sr-only sr-only">
              Transaction review
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <nav aria-label="Main">
              <PendingQueueLink />
            </nav>
            <ApiStatusIndicator />
            {/* Last in the row, as in the chosen mockup: it is reference
                information rather than status, so it sits furthest from the
                things that change. */}
            <Clock />
          </div>
        </div>
      </header>

      {/* pb far larger than pt: a page should end with air under it rather
          than with its last border flush against the viewport edge. */}
      <main id="main" className={`${PAGE_SHELL_CLASS} pt-7 pb-12`}>
        {children}
      </main>
    </div>
  );
}
