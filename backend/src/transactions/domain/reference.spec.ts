import { describe, expect, it } from 'vitest';
import { generateReference, REFERENCE_PREFIX } from './reference.js';

describe('generateReference', () => {
  it('is prefixed and uppercase', () => {
    expect(generateReference()).toMatch(/^TXN-[A-Z0-9]{10}$/);
    expect(generateReference().startsWith(REFERENCE_PREFIX)).toBe(true);
  });

  it('never emits a character that can be misread down a phone line', () => {
    /* The alphabet omits these deliberately: 0/O, 1/I and 1/L are the pairs a
       support agent mistypes, and U is out so a token cannot spell something
       unprintable. A regression here is silent until a customer quotes a
       reference that does not exist. */
    const forbidden = /[OIL01U]/;

    for (let i = 0; i < 2_000; i += 1) {
      const token = generateReference().slice(REFERENCE_PREFIX.length);
      expect(token).not.toMatch(forbidden);
    }
  });

  it('does not repeat itself across a large sample', () => {
    /* Not a proof of uniqueness, which is why the service also handles the
       unique-constraint violation. This catches the real regression: a
       generator that has lost its entropy, for instance by seeding a PRNG or
       by reusing a buffer, and starts returning the same token. */
    const seen = new Set<string>();
    for (let i = 0; i < 20_000; i += 1) {
      seen.add(generateReference());
    }
    expect(seen.size).toBe(20_000);
  });
});
