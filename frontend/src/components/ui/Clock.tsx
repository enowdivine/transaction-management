import { useEffect, useState } from 'react';

/**
 * The current date and time, with its zone named.
 *
 * ── WHY A CLOCK EARNS ITS PLACE IN A PAYMENTS HEADER ──────────────────────
 * Decorative in most products, load bearing here. Every timestamp in this app
 * is rendered in the reader's local zone, and the question a reviewer asks
 * while reconciling against a bank statement is "which day did this move".
 * At 23:30 UTC it is already tomorrow in West Africa, so a screen that shows
 * times without ever naming the zone invites the reader to assume the wrong
 * one. Naming it once, in the masthead, settles it for every other timestamp
 * on the page.
 *
 * The zone is read from the browser rather than hardcoded to WAT, because the
 * app shows local time and a label that disagreed with the times beside it
 * would be worse than no label.
 */
export function Clock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    /* Aligned to the next minute boundary rather than ticking every 60s from
       mount, so the displayed minute changes when the minute actually does.
       A naive interval drifts and updates mid-minute, which looks broken on
       a screen somebody glances at. */
    let timeout: ReturnType<typeof setTimeout>;

    const scheduleNextTick = () => {
      const current = new Date();
      setNow(current);
      const msToNextMinute = 60_000 - (current.getSeconds() * 1000 + current.getMilliseconds());
      timeout = setTimeout(scheduleNextTick, msToNextMinute);
    };

    scheduleNextTick();
    return () => clearTimeout(timeout);
  }, []);

  const date = new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(now);

  /* `timeZoneName: 'short'` gives WAT in Douala, GMT in London, and so on,
     which is the point: it names whatever zone the reader is actually in. */
  const time = new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(now);

  return (
    <p className="text-2xs text-ink-soft tabular hidden items-center gap-2 lg:flex">
      <span>{date}</span>
      {/* `dateTime` so the exact instant is machine readable even though the
          visible text is rounded to the minute. */}
      <time dateTime={now.toISOString()} className="text-ink-muted font-medium">
        {time}
      </time>
    </p>
  );
}
