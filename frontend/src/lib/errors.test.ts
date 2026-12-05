import { describe, expect, it } from 'vitest';
import {
  ApiError,
  NetworkError,
  getErrorMessage,
  getErrorMessages,
  isApiError,
  isConflictError,
  isNotFoundError,
  toApiError,
} from './errors';

const PATH = '/api/transactions';

describe('toApiError', () => {
  it('reads a single string message out of the server error shape', () => {
    const error = toApiError(
      404,
      {
        statusCode: 404,
        message: 'Transaction 7 was not found',
        error: 'Not Found',
        timestamp: '2026-12-04T10:00:00.000Z',
        path: '/api/transactions/7',
      },
      PATH,
    );

    expect(error.messages).toEqual(['Transaction 7 was not found']);
    expect(error.statusCode).toBe(404);
    expect(error.errorName).toBe('Not Found');
    expect(error.path).toBe('/api/transactions/7');
  });

  it('keeps every message when class-validator returns an array of them', () => {
    // One message per failed rule. A form needs all of them, which is why
    // `messages` is always an array rather than a single string.
    const error = toApiError(
      400,
      {
        statusCode: 400,
        message: ['amountMinor must be a positive integer', 'currency must be one of XAF, USD'],
        error: 'Bad Request',
        timestamp: '2026-12-04T10:00:00.000Z',
        path: PATH,
      },
      PATH,
    );

    expect(error.messages).toEqual([
      'amountMinor must be a positive integer',
      'currency must be one of XAF, USD',
    ]);
  });

  it('ignores non-string entries inside a message array', () => {
    const error = toApiError(
      400,
      { message: ['a real message', 42, null, { nested: true }] },
      PATH,
    );
    expect(error.messages).toEqual(['a real message']);
  });

  it('does not throw on a body that is not the documented shape', () => {
    // A proxy's HTML error page, or a null body: the status code the UI
    // branches on must survive a body it cannot read.
    for (const body of [null, undefined, 'Bad Gateway', 42, []]) {
      const error = toApiError(502, body, PATH);
      expect(error).toBeInstanceOf(ApiError);
      expect(error.statusCode).toBe(502);
      expect(error.path).toBe(PATH);
    }
  });

  it('falls back to the status code when the body carries no message', () => {
    expect(toApiError(502, '<html>502 Bad Gateway</html>', PATH).message).toBe(
      'Request failed with status 502',
    );
  });

  it('trusts the transport status over a status in the body', () => {
    // The body is advisory; a proxy or a mis-serialised filter can disagree
    // with the real status, and the conflict branch must follow the transport.
    const error = toApiError(409, { statusCode: 500, message: 'Already decided' }, PATH);
    expect(error.statusCode).toBe(409);
    expect(error.isConflict).toBe(true);
  });

  it('falls back to the request path when the body does not name one', () => {
    expect(toApiError(500, { message: 'boom' }, PATH).path).toBe(PATH);
  });
});

describe('error type guards', () => {
  it('recognises a conflict only on a 409', () => {
    expect(isConflictError(toApiError(409, { message: 'Already approved' }, PATH))).toBe(true);
    expect(isConflictError(toApiError(400, { message: 'Bad input' }, PATH))).toBe(false);
    expect(isConflictError(new Error('nope'))).toBe(false);
  });

  it('recognises a missing transaction only on a 404', () => {
    expect(isNotFoundError(toApiError(404, { message: 'Not found' }, PATH))).toBe(true);
    expect(isNotFoundError(toApiError(409, { message: 'Conflict' }, PATH))).toBe(false);
  });

  it('does not mistake a NetworkError for an ApiError', () => {
    // They render differently: one is "check the API is running", the other is
    // the server's own words.
    expect(isApiError(new NetworkError(new TypeError('fetch failed')))).toBe(false);
  });
});

describe('getErrorMessages', () => {
  it('returns the server messages for an ApiError', () => {
    const error = toApiError(400, { message: ['first', 'second'] }, PATH);
    expect(getErrorMessages(error)).toEqual(['first', 'second']);
    expect(getErrorMessage(error)).toBe('first second');
  });

  it('returns the message of a plain Error, so no error path renders blank', () => {
    expect(getErrorMessages(new NetworkError(new TypeError('fetch failed')))).toEqual([
      'Could not reach the server. Check that the API is running.',
    ]);
    expect(getErrorMessages(new Error('boom'))).toEqual(['boom']);
  });

  it('has a message for a thrown value that is not an Error at all', () => {
    expect(getErrorMessages('a thrown string')).toEqual(['Something went wrong.']);
    expect(getErrorMessages(null)).toEqual(['Something went wrong.']);
  });

  it('returns nothing to render when the server sent no readable message', () => {
    // Documented, not endorsed. ApiError.message has a status-code fallback but
    // `messages` does not, so an HTML error page from a proxy reaches the UI as
    // an empty list and the Alert renders with no text. Pinned so the gap is
    // visible; the fix belongs in errors.ts, not here.
    const error = toApiError(502, '<html>502 Bad Gateway</html>', PATH);
    expect(error.message).toBe('Request failed with status 502');
    expect(getErrorMessages(error)).toEqual([]);
  });
});
