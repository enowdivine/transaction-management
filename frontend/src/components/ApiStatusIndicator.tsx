import { useHealth } from '../queries/useHealth';

/**
 * Small, but it earns its place: when the table is empty or every request
 * fails, the first question is whether the API is running at all. Answering it
 * in the header saves opening the network tab, and it is the one place in the
 * app where a coloured dot is acceptable, because the word sits next to it.
 */
export function ApiStatusIndicator() {
  const { data, isPending, isError } = useHealth();

  const state = isPending
    ? { dot: 'bg-ink-soft', text: 'text-ink-soft', label: 'Checking API' }
    : isError
      ? { dot: 'bg-rejected-ink', text: 'text-rejected-ink', label: 'API unreachable' }
      : { dot: 'bg-approved-ink', text: 'text-approved-ink', label: 'API online' };

  return (
    <p
      className={`text-2xs flex items-center gap-1.5 font-medium ${state.text}`}
      aria-live="polite"
    >
      <span className={`size-1.5 shrink-0 rounded-full ${state.dot}`} aria-hidden="true" />
      {/*
       * The word is hidden on a phone, not the indicator. The dot alone would
       * break this app's own rule that nothing is told apart by colour alone,
       * so the label stays in the accessibility tree through sr-only and the
       * live region keeps announcing the full phrase. The colour is then a
       * reminder for sighted users of a state they can still read by other
       * means, rather than the only carrier of it.
       */}
      <span className="sm:not-sr-only sr-only whitespace-nowrap">{state.label}</span>
      {/*
       * The measured round trip, shown only when there is one. It is the
       * difference between "the API answered" and "the API answered quickly",
       * and on a queue somebody works for an hour the second is the one that
       * changes how the app feels. Hidden below `sm` with the label, since a
       * phone header has no room for it.
       */}
      {data !== undefined && !isError && (
        <span className="text-ink-soft tabular hidden font-normal sm:inline">
          {data.latencyMs}ms
        </span>
      )}
    </p>
  );
}
