import { useCallback, useSyncExternalStore } from 'react';

/**
 * Subscribes to a CSS media query.
 *
 * ── WHY JAVASCRIPT AND NOT A `hidden xl:block` PAIR ────────────────────────
 * The transactions list renders as a table on a wide screen and as cards on a
 * narrow one, and those are genuinely different markup, not one layout with
 * different padding. The cheap way to switch is to render both and hide one
 * with a utility class, and it is wrong here: a screen reader does not care
 * about `display: none`'s sibling, it cares that the document now contains
 * every transaction twice, and a keyboard user tabs through the copy they
 * cannot see. Rendering one of the two is the only version that is correct in
 * the accessibility tree as well as on screen.
 *
 * useSyncExternalStore rather than useState plus an effect: the first paint
 * reads the real value instead of rendering the wrong layout and correcting it
 * after mount, which would flash a table on a phone.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onStoreChange);
      return () => list.removeEventListener('change', onStoreChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query]);

  return useSyncExternalStore(subscribe, getSnapshot);
}

/**
 * The one breakpoint the list switches shape at, named so the table, its
 * skeleton and anything else that has to agree read it from the same place.
 *
 * 80rem is Tailwind's `xl`. It is where it is because of arithmetic, not
 * taste: the table's fixed columns come to 56.25rem and its description
 * column needs roughly 16rem to be worth having, so the table wants about
 * 72rem of measure. The page gives it the viewport less 5rem of gutters, so
 * 80rem is the narrowest window where the table fits without scrolling
 * sideways. Below it, cards.
 */
export const LIST_TABLE_QUERY = '(min-width: 80rem)';
