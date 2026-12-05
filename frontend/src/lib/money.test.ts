import { describe, expect, it } from 'vitest';
import { CURRENCIES, type Currency } from '../api/types';
import { formatAmount, getCurrencyDecimals, isValidMinorUnits, parseMajorToMinor } from './money';

const ZERO_DECIMAL: Currency[] = ['XAF', 'XOF'];
const TWO_DECIMAL: Currency[] = ['USD', 'EUR', 'NGN'];

describe('formatAmount', () => {
  it('keeps every digit of an amount above Number.MAX_SAFE_INTEGER', () => {
    // Protects the string-all-the-way decision: Number('9007199254740993')
    // evaluates to 9007199254740992, so this fails the instant the formatter
    // routes the amount through Number instead of BigInt.
    expect(formatAmount('9007199254740993', 'XAF')).toBe('9,007,199,254,740,993');
    expect(formatAmount('9007199254740993', 'USD')).toBe('90,071,992,547,409.93');
  });

  it('formats a thirty digit amount exactly, with grouping and the decimal point in place', () => {
    // Far beyond any float's reach, and beyond what a reviewer can eyeball:
    // the one case that proves the formatter does arbitrary-precision work
    // rather than merely tolerating slightly large numbers.
    expect(formatAmount('123456789012345678901234567890', 'XAF')).toBe(
      '123,456,789,012,345,678,901,234,567,890',
    );
    expect(formatAmount('123456789012345678901234567890', 'USD')).toBe(
      '1,234,567,890,123,456,789,012,345,678.90',
    );
  });

  it('shows no decimal places for XAF and XOF, which have no minor unit in practice', () => {
    // 1500 XAF is one thousand five hundred francs, not fifteen. Assuming two
    // decimals everywhere would understate every CFA amount by 100x.
    for (const currency of ZERO_DECIMAL) {
      expect(formatAmount('1500', currency)).toBe('1,500');
    }
  });

  it('shows two decimal places for USD, EUR and NGN', () => {
    for (const currency of TWO_DECIMAL) {
      expect(formatAmount('1500', currency)).toBe('15.00');
    }
  });

  it('formats zero per currency class rather than as a bare 0 everywhere', () => {
    expect(formatAmount('0', 'XAF')).toBe('0');
    expect(formatAmount('0', 'USD')).toBe('0.00');
  });

  it('formats the smallest non-zero amount in each currency class', () => {
    expect(formatAmount('1', 'XAF')).toBe('1');
    expect(formatAmount('1', 'USD')).toBe('0.01');
    expect(formatAmount('99', 'USD')).toBe('0.99');
  });

  it('groups only the integer part, leaving the fraction untouched', () => {
    expect(formatAmount('1234567890123', 'USD')).toBe('12,345,678,901.23');
    expect(formatAmount('1234567890123', 'XAF')).toBe('1,234,567,890,123');
  });

  it('keeps the sign outside the grouped digits for a negative amount', () => {
    expect(formatAmount('-150000', 'USD')).toBe('-1,500.00');
    expect(formatAmount('-1500', 'XAF')).toBe('-1,500');
  });

  it('throws on a malformed amount instead of rendering NaN', () => {
    // A non-integer amount means the wire contract broke upstream. Rendering
    // 'NaN' in a money column would hide that; throwing surfaces it.
    expect(() => formatAmount('1500.25', 'USD')).toThrow(TypeError);
    expect(() => formatAmount('', 'USD')).toThrow(TypeError);
    expect(() => formatAmount('1e21', 'USD')).toThrow(TypeError);
  });
});

describe('getCurrencyDecimals', () => {
  it('reports a minor-unit exponent for every currency the app offers', () => {
    // Guards against a currency being added to the union without a decimals
    // entry, which would pad amounts to undefined places.
    for (const currency of CURRENCIES) {
      expect(Number.isInteger(getCurrencyDecimals(currency))).toBe(true);
    }
  });

  it('puts the CFA currencies in the zero-decimal class and the rest on two', () => {
    expect(ZERO_DECIMAL.map(getCurrencyDecimals)).toEqual([0, 0]);
    expect(TWO_DECIMAL.map(getCurrencyDecimals)).toEqual([2, 2, 2]);
  });
});

describe('isValidMinorUnits', () => {
  it('accepts only an optionally signed run of digits', () => {
    expect(isValidMinorUnits('0')).toBe(true);
    expect(isValidMinorUnits('-42')).toBe(true);
    expect(isValidMinorUnits('123456789012345678901234567890')).toBe(true);
    expect(isValidMinorUnits('1.5')).toBe(false);
    expect(isValidMinorUnits('1_000')).toBe(false);
    expect(isValidMinorUnits(' 1')).toBe(false);
  });
});

describe('parseMajorToMinor', () => {
  it('converts a typed major-unit amount without a floating point step', () => {
    // 1500.25 * 100 is 150024.99999999999 in IEEE 754. The string path is the
    // reason this returns the cent exactly.
    expect(parseMajorToMinor('1500.25', 'USD')).toBe('150025');
    expect(parseMajorToMinor('0.01', 'USD')).toBe('1');
    expect(parseMajorToMinor('1500', 'XAF')).toBe('1500');
  });

  it('pads a short fraction out to the currency exponent', () => {
    expect(parseMajorToMinor('1500.5', 'USD')).toBe('150050');
    expect(parseMajorToMinor('1500', 'USD')).toBe('150000');
  });

  it('rejects more decimals than the currency has rather than rounding them away', () => {
    // Silently rounding someone's money is never the right call, so the caller
    // gets null and shows a validation message instead.
    expect(parseMajorToMinor('1500.255', 'USD')).toBeNull();
    expect(parseMajorToMinor('1500.5', 'XAF')).toBeNull();
  });

  it('rejects input that is not a bare positive decimal', () => {
    expect(parseMajorToMinor('', 'USD')).toBeNull();
    expect(parseMajorToMinor('   ', 'USD')).toBeNull();
    expect(parseMajorToMinor('-5', 'USD')).toBeNull();
    expect(parseMajorToMinor('1,500', 'USD')).toBeNull();
    expect(parseMajorToMinor('1500.', 'USD')).toBeNull();
    expect(parseMajorToMinor('abc', 'USD')).toBeNull();
  });

  it('survives a round trip at a magnitude no float could hold', () => {
    const minor = parseMajorToMinor('90071992547409.93', 'USD');
    expect(minor).toBe('9007199254740993');
    expect(formatAmount(minor ?? '', 'USD')).toBe('90,071,992,547,409.93');
  });
});
