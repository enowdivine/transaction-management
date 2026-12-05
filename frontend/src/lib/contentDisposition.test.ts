import { describe, expect, it } from 'vitest';
import { filenameFromContentDisposition } from './contentDisposition';

describe('filenameFromContentDisposition', () => {
  it('reads the quoted form the export endpoint actually sends', () => {
    expect(
      filenameFromContentDisposition(
        'attachment; filename="transactions-2026-12-05-pending-search-douala.csv"',
      ),
    ).toBe('transactions-2026-12-05-pending-search-douala.csv');
  });

  it('reads an unquoted filename', () => {
    expect(filenameFromContentDisposition('attachment; filename=transactions.csv')).toBe(
      'transactions.csv',
    );
  });

  it('prefers the extended form and percent-decodes it', () => {
    expect(
      filenameFromContentDisposition(
        'attachment; filename="fallback.csv"; filename*=UTF-8\'\'transactions%20all.csv',
      ),
    ).toBe('transactions all.csv');
  });

  it('falls back to the plain parameter when the extended charset is undecodable', () => {
    expect(
      filenameFromContentDisposition(
        'attachment; filename="fallback.csv"; filename*=ISO-8859-1\'\'na%EFve.csv',
      ),
    ).toBe('fallback.csv');
  });

  it('falls back to the plain parameter when the extended value is malformed', () => {
    expect(
      filenameFromContentDisposition(
        'attachment; filename="fallback.csv"; filename*=UTF-8\'\'broken%ZZ.csv',
      ),
    ).toBe('fallback.csv');
  });

  it('keeps a quote that was escaped inside the quoted string', () => {
    expect(filenameFromContentDisposition('attachment; filename="say \\"hi\\".csv"')).toBe(
      'say "hi".csv',
    );
  });

  // The value becomes a filename on disk, so a server that sends a path gets
  // its last segment taken and nothing else.
  it('reduces a path to its last segment', () => {
    expect(filenameFromContentDisposition('attachment; filename="../../.bashrc"')).toBe('.bashrc');
    // Doubled, because inside a quoted-string a backslash is the escape
    // character: this is a Windows path correctly encoded, and the parser has
    // to unescape it before it can see the separators.
    expect(filenameFromContentDisposition('attachment; filename="C:\\\\temp\\\\out.csv"')).toBe(
      'out.csv',
    );
    // The same path sent unquoted, where no unescaping applies.
    expect(filenameFromContentDisposition('attachment; filename=C:\\temp\\out.csv')).toBe(
      'out.csv',
    );
  });

  it('strips control characters', () => {
    expect(filenameFromContentDisposition('attachment; filename="a\u0000b\u001fc.csv"')).toBe(
      'abc.csv',
    );
  });

  it('returns null when there is nothing usable to take', () => {
    expect(filenameFromContentDisposition(null)).toBeNull();
    expect(filenameFromContentDisposition('attachment')).toBeNull();
    expect(filenameFromContentDisposition('attachment; filename=""')).toBeNull();
    expect(filenameFromContentDisposition('attachment; filename="   "')).toBeNull();
    expect(filenameFromContentDisposition('attachment; filename=".."')).toBeNull();
    expect(filenameFromContentDisposition('attachment; filename="/"')).toBeNull();
  });
});
