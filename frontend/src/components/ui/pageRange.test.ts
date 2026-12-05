import { describe, expect, it } from 'vitest';
import { pageRange, type PageSlot } from './pageRange';

const LONG = 50;

function numbers(slots: PageSlot[]): number[] {
  return slots.filter((slot): slot is number => slot !== 'gap');
}

/** How many pages each gap stands in for, in order. */
function gapWidths(slots: PageSlot[]): number[] {
  const widths: number[] = [];
  for (let index = 0; index < slots.length; index += 1) {
    if (slots[index] !== 'gap') continue;
    const before = slots[index - 1];
    const after = slots[index + 1];
    if (typeof before !== 'number' || typeof after !== 'number') {
      throw new Error('A gap must sit between two page numbers');
    }
    widths.push(after - before - 1);
  }
  return widths;
}

describe('pageRange', () => {
  it('keeps the slot count constant while the current page moves through a long range', () => {
    // This is the property that stops the control reflowing under the cursor:
    // the user clicks "next" repeatedly, and every control must stay put.
    const counts = new Set<number>();
    for (let page = 5; page <= LONG - 4; page += 1) {
      counts.add(pageRange(page, LONG).length);
    }
    expect(counts).toEqual(new Set([7]));
  });

  it('keeps the slot count constant at a wider sibling setting too', () => {
    const counts = new Set<number>();
    for (let page = 7; page <= LONG - 6; page += 1) {
      counts.add(pageRange(page, LONG, 2).length);
    }
    expect(counts).toEqual(new Set([9]));
  });

  it('keeps the same width at either end of a long range', () => {
    // This test previously documented a defect: the module promised a fixed
    // width and delivered 4 slots on page 1 against 7 in the middle, so the
    // control reflowed under the cursor as you paged off the first page. The
    // window is now widened on the opposite side near an end, and these are
    // the counts that prove it.
    expect(pageRange(1, LONG)).toEqual([1, 2, 3, 4, 5, 'gap', LONG]);
    expect(pageRange(2, LONG)).toEqual([1, 2, 3, 4, 5, 'gap', LONG]);
    expect(pageRange(LONG, LONG)).toEqual([1, 'gap', LONG - 4, LONG - 3, LONG - 2, LONG - 1, LONG]);
    expect(pageRange(LONG - 1, LONG)).toEqual([
      1,
      'gap',
      LONG - 4,
      LONG - 3,
      LONG - 2,
      LONG - 1,
      LONG,
    ]);
  });

  it('never renders a gap in place of a single page', () => {
    // A gap that hides one page is strictly worse than the page: same width,
    // less information, and nothing to click.
    for (let page = 1; page <= LONG; page += 1) {
      for (const width of gapWidths(pageRange(page, LONG))) {
        expect(width).toBeGreaterThan(1);
      }
    }
  });

  it('always offers the first and the last page, wherever the cursor is', () => {
    for (let page = 1; page <= LONG; page += 1) {
      const slots = pageRange(page, LONG);
      expect(slots.at(0)).toBe(1);
      expect(slots.at(-1)).toBe(LONG);
    }
  });

  it('always includes the current page', () => {
    for (let page = 1; page <= LONG; page += 1) {
      expect(pageRange(page, LONG)).toContain(page);
    }
  });

  it('lists every page with no gap when the whole range fits', () => {
    expect(pageRange(1, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageRange(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // 8 pages is the first total that cannot fit in 2 * siblings + 5 slots,
    // so one gap appears and the row still spends its full width.
    expect(pageRange(1, 8)).toEqual([1, 2, 3, 4, 5, 'gap', 8]);
  });

  it('returns ascending page numbers', () => {
    for (let page = 1; page <= LONG; page += 1) {
      const pages = numbers(pageRange(page, LONG));
      expect(pages).toEqual([...pages].sort((a, b) => a - b));
      expect(new Set(pages).size).toBe(pages.length);
    }
  });

  it('renders a single slot when there is only one page', () => {
    expect(pageRange(1, 1)).toEqual([1]);
  });

  it('clamps a total below one to a single page', () => {
    // meta.totalPages is 0 on an empty result set, and the pager must not
    // produce a page 0 link from it.
    expect(pageRange(1, 0)).toEqual([1]);
    expect(pageRange(3, -2)).toEqual([1]);
  });

  it('clamps a current page outside the range to the nearest end', () => {
    // A hand-edited URL can ask for page 0 or page 9999; neither should make
    // the pager render a page that does not exist.
    expect(pageRange(0, LONG)).toEqual(pageRange(1, LONG));
    expect(pageRange(-5, LONG)).toEqual(pageRange(1, LONG));
    expect(pageRange(9999, LONG)).toEqual(pageRange(LONG, LONG));
  });
});
