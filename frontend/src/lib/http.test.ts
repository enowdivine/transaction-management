import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from './errors';
import { request, type QueryValue } from './http';

/** The URL fetch was last called with, so query building can be asserted. */
interface FetchSpy {
  url: string;
}

function stubFetch(respond: (url: string) => Response): FetchSpy {
  const spy: FetchSpy = { url: '' };
  // `request` always calls fetch with a URL string, so the stub narrows to
  // that rather than restating fetch's full RequestInfo signature.
  vi.stubGlobal('fetch', (input: string | URL): Promise<Response> => {
    spy.url = typeof input === 'string' ? input : input.href;
    return Promise.resolve(respond(spy.url));
  });
  return spy;
}

function stubFailingFetch(cause: Error): void {
  vi.stubGlobal('fetch', (): Promise<Response> => Promise.reject(cause));
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Asserts the request rejected with an ApiError and hands it back to inspect. */
async function expectApiError(path: string, query?: Record<string, QueryValue>): Promise<ApiError> {
  try {
    await request<unknown>(path, query === undefined ? {} : { query });
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('Expected the request to reject with an ApiError');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('request', () => {
  it('returns the decoded payload on a 2xx', () => {
    stubFetch(() => json({ data: [], meta: { total: 0 } }, 200));
    return expect(request<{ meta: { total: number } }>('/api/transactions')).resolves.toEqual({
      data: [],
      meta: { total: 0 },
    });
  });

  it('turns a single-string server message into an error the UI can show', async () => {
    stubFetch(() =>
      json(
        {
          statusCode: 404,
          message: 'Transaction 7 was not found',
          error: 'Not Found',
          timestamp: '2026-12-04T10:00:00.000Z',
          path: '/api/transactions/7',
        },
        404,
      ),
    );

    const error = await expectApiError('/api/transactions/7');
    expect(error.messages).toEqual(['Transaction 7 was not found']);
    expect(error.isNotFound).toBe(true);
  });

  it('keeps every message when the server sends an array of them', async () => {
    // class-validator returns one message per failed rule, so the array form
    // is the normal shape of a 400 from this API, not an edge case.
    stubFetch(() =>
      json(
        {
          statusCode: 400,
          message: ['amountMinor must be a positive integer', 'currency should not be empty'],
          error: 'Bad Request',
          timestamp: '2026-12-04T10:00:00.000Z',
          path: '/api/transactions',
        },
        400,
      ),
    );

    const error = await expectApiError('/api/transactions');
    expect(error.messages).toHaveLength(2);
    expect(error.message).toBe('amountMinor must be a positive integer');
  });

  it('does not throw a parse error when an error response is not JSON', async () => {
    // A proxy's HTML page must not mask the status code the UI branches on: a
    // SyntaxError here would be reported instead of the 502.
    stubFetch(
      () =>
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
    );

    const error = await expectApiError('/api/transactions');
    expect(error.statusCode).toBe(502);
    expect(error.message).toBe('Request failed with status 502');
  });

  it('does not throw when an error response has an empty body', async () => {
    stubFetch(() => new Response('', { status: 500 }));
    expect((await expectApiError('/api/transactions')).statusCode).toBe(500);
  });

  it('reads an empty success body as no payload', () => {
    stubFetch(() => new Response(null, { status: 204 }));
    return expect(request<null>('/api/transactions/7')).resolves.toBeNull();
  });

  it('reports an unreachable server as a NetworkError, not as a failed request', async () => {
    // fetch rejects for a down server, DNS and CORS alike. None of those is
    // something the server said, so they must not render as a server message.
    const cause = new TypeError('fetch failed');
    stubFailingFetch(cause);

    await expect(request('/api/transactions')).rejects.toBeInstanceOf(NetworkError);
    await expect(request('/api/transactions')).rejects.toMatchObject({ cause });
  });

  it('rethrows an abort unchanged so a cancelled query is not shown as an error', async () => {
    // React Query aborts in-flight requests when filters change; that is not a
    // failure and must not reach an error state.
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    stubFailingFetch(abort);

    await expect(request('/api/transactions')).rejects.toBe(abort);
  });

  it('omits empty query parameters instead of filtering on an empty string', async () => {
    // Sending `search=` would make the server filter on the empty string
    // rather than not filter at all.
    const spy = stubFetch(() => json({ data: [] }, 200));
    await request('/api/transactions', {
      query: { search: '', status: 'PENDING', page: 2, sort: null, pageSize: undefined },
    });

    const url = new URL(spy.url);
    expect(url.searchParams.get('status')).toBe('PENDING');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.has('search')).toBe(false);
    expect(url.searchParams.has('sort')).toBe(false);
    expect(url.searchParams.has('pageSize')).toBe(false);
  });

  it('resolves the path against the configured API origin', async () => {
    const spy = stubFetch(() => json({ data: [] }, 200));
    await request('/api/transactions');
    expect(new URL(spy.url).pathname).toBe('/api/transactions');
  });
});
