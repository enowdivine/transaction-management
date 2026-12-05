import { TransactionStatus, type Transaction } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { CSV_ROW_TERMINATOR, UTF8_BOM } from '../common/csv.js';
import { MAX_AMOUNT_MINOR } from './domain/minor-units.js';
import {
  TRANSACTION_CSV_COLUMNS,
  TRANSACTION_CSV_HEADER,
  toTransactionCsvRow,
  transactionExportFilename,
} from './transaction-csv.mapper.js';

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE SPREADSHEET-SAFETY TESTS. NO DATABASE, ON PURPOSE.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Everything asserted here is a property of one row's text, so a database
 * would add setup time and nothing else. The parts of the export that are
 * genuinely about the data, that the filters select the same set the list
 * endpoint does and that the batched walk returns every row once, need a real
 * table and live in transactions.service.spec.ts.
 *
 * ── WHY THE ASSERTIONS GO THROUGH A PARSER ────────────────────────────────
 * The interesting cases are about what a SPREADSHEET reads, and asserting on
 * escaped bytes tests the escaping against itself: `expect(line).toContain
 * ('"a,b"')` passes just as happily if the quoting is wrong in a way that
 * shifts the following columns. Parsing the line back and asserting on the
 * cell is the only version of this test that can fail for the right reason.
 */

/** A minimal RFC 4180 reader: quoted fields, doubled quotes, CRLF rows. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let at = 0;

  while (at < text.length) {
    const character = text[at];

    if (quoted) {
      if (character === '"') {
        if (text[at + 1] === '"') {
          /* A doubled quote inside a quoted field is one literal quote: RFC
             4180 section 2.7. */
          field += '"';
          at += 2;
          continue;
        }
        quoted = false;
        at += 1;
        continue;
      }
      field += character;
      at += 1;
      continue;
    }

    if (character === '"' && field.length === 0) {
      quoted = true;
      at += 1;
      continue;
    }

    if (character === ',') {
      row.push(field);
      field = '';
      at += 1;
      continue;
    }

    if (character === '\r' && text[at + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      at += 2;
      continue;
    }

    field += character;
    at += 1;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/** One parsed row as a column-name to cell map, which is how the tests read. */
function cellsOf(row: Transaction): Record<string, string> {
  const parsed = parseCsv(toTransactionCsvRow(row));
  expect(parsed).toHaveLength(1);

  return Object.fromEntries(
    TRANSACTION_CSV_COLUMNS.map((column, index) => [column, parsed[0][index]]),
  );
}

const CREATED_AT = new Date('2026-03-14T23:30:45.123Z');

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: '0f0b9a3e-6c3a-4a1e-9d7f-2b8c1e5a4d33',
    reference: 'TXN-7K2M9PQ4XZ',
    amountMinor: 150_000n,
    currency: 'XAF',
    description: 'Douala merchant payout',
    status: TransactionStatus.PENDING,
    createdAt: CREATED_AT,
    updatedAt: new Date('2026-03-15T08:00:00.000Z'),
    ...overrides,
  };
}

describe('the CSV header', () => {
  it('names every column once, in order, and ends with CRLF', () => {
    expect(TRANSACTION_CSV_HEADER).toBe(
      `${TRANSACTION_CSV_COLUMNS.join(',')}${CSV_ROW_TERMINATOR}`,
    );
    /* The two amount columns are the point of the header: a single `amount`
       would be ambiguous between 1500 XAF and 15.00 USD. */
    expect(TRANSACTION_CSV_COLUMNS).toContain('amount_minor');
    expect(TRANSACTION_CSV_COLUMNS).toContain('amount');
  });

  it('carries no BOM of its own, because the stream adds exactly one', () => {
    /* A BOM per chunk would put `\uFEFF` in the middle of the file, where
       Excel renders it as a visible box rather than ignoring it. */
    expect(TRANSACTION_CSV_HEADER.startsWith(UTF8_BOM)).toBe(false);
  });
});

describe('formula injection', () => {
  /**
   * ── WHY THIS IS A SECURITY TEST AND NOT A FORMATTING TEST ───────────────
   * `description` is free text supplied by whoever created the transaction,
   * and the file is opened by a reviewer with a real workstation. A cell
   * beginning with `=` is evaluated by Excel, LibreOffice and Google Sheets,
   * so an attacker who can create a transaction can run a formula in the
   * reviewer's spreadsheet: `=cmd|'/c calc'!A1` or a HYPERLINK that posts the
   * rest of the row to a server they own. Neutralising the lead character is
   * the fix, and this is the test that it is applied to the field that is
   * actually attacker-controlled.
   */
  it('neutralises a description that begins with =', () => {
    const cells = cellsOf(transaction({ description: "=cmd|'/c calc'!A1" }));

    /* The apostrophe is the spreadsheet's own text marker: Excel shows the
       string and evaluates nothing. */
    expect(cells.description).toBe("'=cmd|'/c calc'!A1");
    expect(cells.description.startsWith('=')).toBe(false);
  });

  it.each([
    ['=', '=1+1'],
    ['+', '+1+1'],
    ['-', '-1+1'],
    ['@', '@SUM(A1:A9)'],
    /* Leading whitespace of these two kinds is stripped by the spreadsheet
       before it classifies the cell, so they smuggle a formula past a guard
       that only looks at the first visible character. */
    ['a tab', '\t=1+1'],
    ['a carriage return', '\r=1+1'],
  ])('neutralises a description beginning with %s', (_label, description) => {
    const cells = cellsOf(transaction({ description }));

    expect(cells.description).toBe(`'${description}`);
  });

  it('leaves an ordinary description byte-identical', () => {
    /* The guard applies only to a dangerous FIRST character. A description
       that merely contains `=` or `-` is untouched, because altering every
       value would make the export disagree with the database for no reason. */
    const description = 'Invoice 2026-03 total = 15 units';
    const cells = cellsOf(transaction({ description }));

    expect(cells.description).toBe(description);
  });

  it('does not neutralise the numeric columns', () => {
    /* An apostrophe on `amount_minor` would turn the authoritative money
       column into text, and a reviewer's SUM() would silently return 0. */
    const cells = cellsOf(transaction({ amountMinor: 1_500n }));

    expect(cells.amount_minor).toBe('1500');
    expect(cells.amount_minor.startsWith("'")).toBe(false);
  });
});

describe('RFC 4180 quoting', () => {
  it('round-trips a field containing a comma, a quote and a newline', () => {
    /* All three in one value, because they interact: the newline has to stay
       inside the quoted field, the quote has to be doubled without ending the
       field, and the comma must not split the row. Any one of them handled
       wrongly shifts every column after `description`. */
    const description = 'Payout, "urgent"\nsecond line';
    const cells = cellsOf(transaction({ description }));

    expect(cells.description).toBe(description);
    /* And the row still has its full width, which is what a mis-quoted comma
       would destroy. */
    expect(Object.keys(cells)).toHaveLength(TRANSACTION_CSV_COLUMNS.length);
    expect(cells.created_at).toBe(CREATED_AT.toISOString());
  });

  it('writes a null description as an empty field, not the word null', () => {
    const cells = cellsOf(transaction({ description: null }));

    expect(cells.description).toBe('');
  });

  it('terminates the row with CRLF', () => {
    expect(toTransactionCsvRow(transaction()).endsWith('\r\n')).toBe(true);
  });
});

describe('the two amount columns', () => {
  it('gives XAF no decimal places and USD two', () => {
    /* ── THE CURRENCY-EXPONENT TEST ──────────────────────────────────────
       Dividing every amount by 100 overstates every CFA figure a hundredfold;
       dividing none understates every dollar figure the same way. Both read
       as plausible in a spreadsheet, which is why both are asserted against
       the same minor-unit integer. */
    const xaf = cellsOf(
      transaction({ currency: 'XAF', amountMinor: 150_000n }),
    );
    const usd = cellsOf(
      transaction({ currency: 'USD', amountMinor: 150_000n }),
    );

    expect(xaf.amount_minor).toBe('150000');
    expect(xaf.amount).toBe('150000');

    expect(usd.amount_minor).toBe('150000');
    expect(usd.amount).toBe('1500.00');
  });

  it('pads an amount smaller than one major unit', () => {
    const cells = cellsOf(transaction({ currency: 'USD', amountMinor: 5n }));

    expect(cells.amount).toBe('0.05');
  });

  it('carries an amount above Number.MAX_SAFE_INTEGER exactly', () => {
    /* ── THE TEST THE INTEGER COLUMN EXISTS FOR ──────────────────────────
       Any code path that routes this through a double returns
       9223372036854775808, and the file would be wrong by a digit nobody
       would ever spot. The decimal column is derived from the same bigint, so
       it is asserted too. */
    const cells = cellsOf(
      transaction({ currency: 'USD', amountMinor: MAX_AMOUNT_MINOR }),
    );

    expect(cells.amount_minor).toBe('9223372036854775807');
    expect(BigInt(cells.amount_minor)).toBe(MAX_AMOUNT_MINOR);
    expect(cells.amount).toBe('92233720368547758.07');

    /* And the proof that the string is doing real work: the same value as a
       JavaScript number is a different value. */
    expect(Number(cells.amount_minor).toString()).not.toBe(cells.amount_minor);
  });

  it('uses no thousands separator, which would need quoting or break parsing', () => {
    const cells = cellsOf(transaction({ amountMinor: 9_876_543n }));

    expect(cells.amount_minor).toBe('9876543');
    expect(cells.amount).toBe('9876543');
  });

  it('leaves the decimal column empty for a currency whose exponent is unknown', () => {
    /* Unreachable through the API, which allow-lists the currency, and
       reachable through an import. The authoritative column still carries the
       exact integer; the derived one is empty rather than carrying a guess
       that would be wrong by a factor of 100. */
    const cells = cellsOf(
      transaction({ currency: 'ZZZ', amountMinor: 1_500n }),
    );

    expect(cells.amount_minor).toBe('1500');
    expect(cells.amount).toBe('');
  });
});

describe('the date columns', () => {
  it('writes the machine column as ISO 8601 in UTC', () => {
    const cells = cellsOf(transaction());

    expect(cells.created_at).toBe('2026-03-14T23:30:45.123Z');
    expect(cells.updated_at).toBe('2026-03-15T08:00:00.000Z');
  });

  it('writes the human column in WAT, which is a different calendar day', () => {
    /* ── WHY THE SECOND COLUMN EARNS ITS PLACE ───────────────────────────
       This is the exact case it exists for. 23:30:45 UTC on the 14th is
       00:30:45 WAT on the 15th, so a reviewer matching this row against a
       Cameroonian bank statement on the UTC column alone concludes the two
       systems disagree about which day the money moved. */
    const cells = cellsOf(transaction());

    expect(cells.created_at_wat).toBe('2026-03-15 00:30:45');
  });

  it('does not depend on the server time zone', () => {
    /* Reading the shifted instant's UTC fields is what makes this true. An
       implementation using getHours() would produce a different file on a
       laptop set to Africa/Douala than in a container set to UTC, and the
       difference would be invisible until two people compared exports. */
    const previous = process.env.TZ;
    try {
      process.env.TZ = 'America/New_York';
      expect(cellsOf(transaction()).created_at_wat).toBe('2026-03-15 00:30:45');
      process.env.TZ = 'Asia/Tokyo';
      expect(cellsOf(transaction()).created_at_wat).toBe('2026-03-15 00:30:45');
    } finally {
      process.env.TZ = previous;
    }
  });
});

describe('the download filename', () => {
  const exportedAt = new Date('2026-03-15T09:41:00.000Z');

  it('names the date and says when nothing is filtered', () => {
    expect(transactionExportFilename({}, exportedAt)).toBe(
      'transactions-2026-03-15-all.csv',
    );
  });

  it('names the status and the search term, so four downloads are tellable apart', () => {
    expect(
      transactionExportFilename(
        { status: TransactionStatus.PENDING, search: 'Douala payout' },
        exportedAt,
      ),
    ).toBe('transactions-2026-03-15-pending-search-douala-payout.csv');
  });

  it.each([
    ['a quote, which would end the filename token early', 'a"b'],
    ['a CRLF, which would be header injection', 'a\r\nX-Evil: 1'],
    ['a path separator', '../../etc/passwd'],
    ['a semicolon, which would start another header parameter', 'a;b'],
    ['non-ASCII, which a header value cannot carry raw', 'Yaoundé'],
  ])('keeps %s out of the header', (_label, search) => {
    const filename = transactionExportFilename({ search }, exportedAt);

    /* An allow-list, asserted as one: the result is only ever these
       characters, whatever arrives. Checking for the known-bad characters
       instead would mean keeping that list correct forever. */
    expect(filename).toMatch(/^[a-z0-9.-]+\.csv$/);
  });

  it('still marks the export as filtered when the term slugs to nothing', () => {
    /* Otherwise a search for `???` and an unfiltered export would download
       under the same name and be reconciled as the same file. */
    expect(transactionExportFilename({ search: '???' }, exportedAt)).toBe(
      'transactions-2026-03-15-all-search.csv',
    );
  });

  it('bounds the length, because search accepts a hundred characters', () => {
    const filename = transactionExportFilename(
      { search: 'a'.repeat(100) },
      exportedAt,
    );

    expect(filename.length).toBeLessThan(64);
    expect(filename.endsWith('-.csv')).toBe(false);
  });
});
