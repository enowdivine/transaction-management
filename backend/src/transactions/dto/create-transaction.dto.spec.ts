import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_MINOR } from '../domain/minor-units.js';
import { CreateTransactionDto } from './create-transaction.dto.js';

/**
 * The create body's validation, at the layer that owns it.
 *
 * ── WHY HERE AND NOT ONLY OVER HTTP ──────────────────────────────────────
 * The end-to-end suite proves the pipe is wired up and that a value survives
 * a real JSON round trip, which is the assertion that matters most and which
 * only HTTP can make. It is a poor place to enumerate twenty rejected spellings
 * of an amount, because each one costs a request and a database connection.
 *
 * This suite runs the same transform and the same validators the global
 * ValidationPipe runs, in process, so every rejected form can be listed with
 * the message the caller will actually read. The pair is deliberate: the shape
 * of the contract is asserted here, the fact that it is plugged in is asserted
 * there.
 */
describe('CreateTransactionDto', () => {
  /** Exactly what the ValidationPipe does: transform, then validate. */
  function parse(body: Record<string, unknown>) {
    const dto = plainToInstance(CreateTransactionDto, body);
    const errors = validateSync(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    return {
      dto,
      messages: errors.flatMap((error) =>
        Object.values(error.constraints ?? {}),
      ),
    };
  }

  function expectAccepted(body: Record<string, unknown>): CreateTransactionDto {
    const { dto, messages } = parse(body);
    expect(messages).toEqual([]);
    return dto;
  }

  function expectRejected(body: Record<string, unknown>): string {
    const { messages } = parse(body);
    /* One message, not three. The replaced `@IsInt() @IsPositive() @Max()`
       stack answered a string amount with all three of its messages, two of
       which were false. A caller shown a list of contradictory reasons cannot
       tell which rule it broke. */
    expect(messages).toHaveLength(1);
    return messages[0];
  }

  describe('amountMinor as a decimal string', () => {
    it('is accepted and parsed to the exact same integer', () => {
      const dto = expectAccepted({ amountMinor: '150000' });

      expect(dto.amountMinor).toBe(150_000n);
      expect(typeof dto.amountMinor).toBe('bigint');
    });

    it('carries a value far above 2^53 without losing a digit', () => {
      /* ── THE TEST THAT FAILS IF ANYBODY REACHES FOR Number() ───────────
         9007199254740993 is the first integer a double cannot represent:
         `Number('9007199254740993')` is 9007199254740992. Any implementation
         that validates or parses the string by converting to a number stores
         the even value and this assertion catches it. */
      const dto = expectAccepted({ amountMinor: '9007199254740993' });

      expect(dto.amountMinor).toBe(9_007_199_254_740_993n);
    });

    it('accepts the largest value the BIGINT column can hold', () => {
      const dto = expectAccepted({ amountMinor: MAX_AMOUNT_MINOR.toString() });

      expect(dto.amountMinor).toBe(MAX_AMOUNT_MINOR);
    });

    it('rejects one unit above the column, naming the bound', () => {
      const message = expectRejected({
        amountMinor: (MAX_AMOUNT_MINOR + 1n).toString(),
      });

      expect(message).toContain(MAX_AMOUNT_MINOR.toString());
      expect(message).toMatch(/64-bit/);
    });

    /* Each form gets its own message, and the assertion is on the part of the
       message that identifies the mistake rather than on the whole sentence,
       so wording can be improved without rewriting the test. */
    it.each([
      ['empty', '', /must not be empty/],
      ['padded with whitespace', ' 150000 ', /whitespace/],
      ['a tab', '\t150000', /whitespace/],
      ['signed negative', '-5', /no sign/],
      ['signed positive', '+5', /no sign/],
      ['decimal', '1.5', /no decimal separator/],
      ['comma grouped', '1,500', /no decimal separator/],
      ['exponent notation', '1e5', /exponent notation/],
      ['uppercase exponent', '1E5', /exponent notation/],
      ['hexadecimal', '0x10', /Hexadecimal/],
      ['binary', '0b1010', /Hexadecimal/],
      ['not a number at all', 'fifteen', /only the digits/],
      ['zero', '0', /greater than zero/],
      ['leading zeroes', '0150000', /leading zeroes/],
    ])('rejects %s', (_label, amountMinor, expected) => {
      expect(expectRejected({ amountMinor })).toMatch(expected);
    });
  });

  describe('amountMinor as a JSON number', () => {
    it('is still accepted, because 150000 is what a caller writes by hand', () => {
      expect(expectAccepted({ amountMinor: 150_000 }).amountMinor).toBe(
        150_000n,
      );
    });

    it('accepts the largest JSON-safe integer exactly', () => {
      expect(
        expectAccepted({ amountMinor: Number.MAX_SAFE_INTEGER }).amountMinor,
      ).toBe(9_007_199_254_740_991n);
    });

    it('refuses a number above the safe range and points at the string form', () => {
      /* ── WHY THIS IS NOT CLAMPED, ROUNDED OR ACCEPTED ──────────────────
         By the time this value reaches the DTO it is already 9007199254740992:
         `JSON.parse` rounded it and raised nothing. Storing it would record a
         figure the caller never sent, in a money column. The message has to
         name the string form, because that is the only way to send the value
         the caller meant. */
      /* Built with `Number()` rather than written as a literal, because a
         literal of this value is itself a lint error for precisely the reason
         this test exists: the type cannot represent it. What is passed in is
         what `JSON.parse` hands a handler, which is 9007199254740992. */
      const message = expectRejected({
        amountMinor: Number('9007199254740993'),
      });

      expect(message).toMatch(/already been rounded/);
      expect(message).toMatch(/decimal string/);
    });

    it.each([
      ['fractional', 1.5, /whole number/],
      ['zero', 0, /greater than zero/],
      ['negative', -1, /greater than zero/],
      ['not finite', Number.POSITIVE_INFINITY, /finite/],
    ])('rejects %s', (_label, amountMinor, expected) => {
      expect(expectRejected({ amountMinor })).toMatch(expected);
    });
  });

  describe('amountMinor of the wrong type entirely', () => {
    it.each([
      ['null', null],
      ['missing', undefined],
      ['a boolean', true],
      ['an array', ['150000']],
      ['an object', { amount: 150_000 }],
    ])(
      'rejects %s with one message naming both accepted forms',
      (_l, value) => {
        const message = expectRejected({ amountMinor: value });

        expect(message).toMatch(/JSON number/);
        expect(message).toMatch(/decimal string/);
      },
    );
  });

  describe('the fields that are not amountMinor', () => {
    it('defaults nothing in the DTO, so the service owns the default currency', () => {
      const dto = expectAccepted({ amountMinor: '1' });

      expect(dto.currency).toBeUndefined();
      expect(dto.description).toBeUndefined();
    });

    it('accepts the currency codes the API emits and refuses lowercase', () => {
      expect(
        expectAccepted({ amountMinor: '1', currency: 'XAF' }).currency,
      ).toBe('XAF');
      expect(expectRejected({ amountMinor: '1', currency: 'xaf' })).toMatch(
        /currency must be one of/,
      );
    });

    it('treats a null description as absent, which is the value a response carries', () => {
      /* The round-trip case: `GET` returns `"description": null` for a
         transaction created without one, and a client that sends the whole
         object back must not be told null is invalid. `@IsOptional()` treats
         null and undefined alike, which is what makes this pass. */
      expect(
        expectAccepted({ amountMinor: '1', description: null }).description,
      ).toBeNull();
    });

    it('refuses a server-owned field rather than ignoring it', () => {
      expect(expectRejected({ amountMinor: '1', status: 'APPROVED' })).toMatch(
        /should not exist/,
      );
    });
  });
});
