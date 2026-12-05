import { describe, expect, it } from 'vitest';
import { groupServerMessages } from './serverErrors';

const FIELDS = ['amountMinor', 'currency', 'description'] as const;

describe('groupServerMessages', () => {
  it('files a class-validator message under the field it names', () => {
    const { fieldMessages, formMessages } = groupServerMessages(
      ['amountMinor must be a positive integer', 'currency should not be empty'],
      FIELDS,
    );

    expect(fieldMessages).toEqual({
      amountMinor: ['amountMinor must be a positive integer'],
      currency: ['currency should not be empty'],
    });
    expect(formMessages).toEqual([]);
  });

  it('collects every message about the same field', () => {
    const { fieldMessages } = groupServerMessages(
      ['currency should not be empty', 'currency must be one of XAF, XOF, USD, EUR, NGN'],
      FIELDS,
    );
    expect(fieldMessages.currency).toHaveLength(2);
  });

  it('keeps a message it cannot attribute instead of dropping it', () => {
    // The prefix match is a heuristic, so it has to fail safe: an unrecognised
    // message is still shown, at form level, never swallowed.
    const { fieldMessages, formMessages } = groupServerMessages(
      ['Validation failed', 'amountMinor must be a positive integer'],
      FIELDS,
    );

    expect(formMessages).toEqual(['Validation failed']);
    expect(fieldMessages.amountMinor).toHaveLength(1);
  });

  it('does not let a field name match a longer word that merely starts with it', () => {
    // "description" must not claim a message about a hypothetical
    // "descriptionLabel", or the message lands under the wrong input.
    const { fieldMessages, formMessages } = groupServerMessages(
      ['descriptionLabel must be a string'],
      FIELDS,
    );

    expect(fieldMessages.description).toBeUndefined();
    expect(formMessages).toEqual(['descriptionLabel must be a string']);
  });

  it('matches the field name whatever case the server used', () => {
    const { fieldMessages } = groupServerMessages(['AmountMinor must not be empty'], FIELDS);
    expect(fieldMessages.amountMinor).toEqual(['AmountMinor must not be empty']);
  });

  it('returns empty groups for no messages', () => {
    expect(groupServerMessages([], FIELDS)).toEqual({ fieldMessages: {}, formMessages: [] });
  });
});
