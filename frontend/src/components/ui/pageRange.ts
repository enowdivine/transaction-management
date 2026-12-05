/** A rendered slot in the pager: a page to jump to, or a gap. */
export type PageSlot = number | 'gap';

/**
 * The page numbers to show, with gaps where pages are skipped.
 *
 * ── WHY THE WIDTH IS FIXED ────────────────────────────────────────────────
 * The naive version renders one slot per page, which is fine at 25 pages and
 * absurd at 25,000. The next naive version shows a window around the current
 * page, which is fine until the window's width changes as you page and every
 * control shifts under the cursor.
 *
 * So the slot count is constant: first, last, a window around the current
 * page, and a gap marker wherever a run was skipped. The row never reflows
 * while paging, which matters because the user is clicking in it repeatedly.
 *
 * A gap is rendered as text, not as a button. Pagers that make the ellipsis
 * jump by ten are guessing at an intent the user did not express, and the
 * same click lands somewhere different depending on where you already were.
 *
 * @param current    1-based current page.
 * @param totalPages Total pages, 1 or more.
 * @param siblings   Pages either side of the current one.
 */
export function pageRange(current: number, totalPages: number, siblings = 1): PageSlot[] {
  const last = Math.max(totalPages, 1);
  const page = Math.min(Math.max(current, 1), last);

  /* first + last + current + two gaps + the window either side. Below this
     every page fits and no gap is ever needed, so the whole thing is listed
     and the branches below never run. */
  const maxSlots = siblings * 2 + 5;
  if (last <= maxSlots) {
    return Array.from({ length: last }, (_, index) => index + 1);
  }

  /* The window is widened on the opposite side when the current page sits
     near an end, so the total slot count is the same on page 1 as on page 25.
     Without this the row genuinely does reflow: at 50 pages the naive version
     renders 5 slots on page 1 and 7 in the middle, and every control shifts
     under the cursor as you page off the first page. A test pins the count. */
  const interior = maxSlots - 2; // everything except the permanent first and last
  let windowStart = Math.max(page - siblings, 2);
  let windowEnd = Math.min(page + siblings, last - 1);

  /* Each gap consumes one of the interior slots, so the window may fill
     whatever the gaps do not. */
  const gapsIfCentred = (windowStart > 3 ? 1 : 0) + (windowEnd < last - 2 ? 1 : 0);
  const windowRoom = interior - gapsIfCentred;

  if (windowEnd - windowStart + 1 < windowRoom) {
    if (page - siblings <= 2) {
      windowEnd = Math.min(windowStart + windowRoom - 1, last - 1);
    } else {
      windowStart = Math.max(windowEnd - windowRoom + 1, 2);
    }
  }

  /* A gap that would hide exactly one page is worse than the page: the
     ellipsis is the same width and tells the reader less. Both ends are
     widened by one in that case, which also keeps the slot count constant. */
  const showLeadingGap = windowStart > 3;
  const showTrailingGap = windowEnd < last - 2;

  const slots: PageSlot[] = [1];

  if (showLeadingGap) {
    slots.push('gap');
  } else {
    for (let index = 2; index < windowStart; index += 1) slots.push(index);
  }

  for (let index = windowStart; index <= windowEnd; index += 1) slots.push(index);

  if (showTrailingGap) {
    slots.push('gap');
  } else {
    for (let index = windowEnd + 1; index < last; index += 1) slots.push(index);
  }

  slots.push(last);
  return slots;
}
