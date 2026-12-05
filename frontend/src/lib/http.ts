import { filenameFromContentDisposition } from './contentDisposition';
import { NetworkError, toApiError } from './errors';

/**
 * Single fetch wrapper. Owns the base URL, JSON encoding/decoding and the
 * non-2xx to typed-error translation, so no component ever calls fetch and no
 * component ever inspects response.ok.
 */

function resolveApiOrigin(): string {
  const configured = import.meta.env.VITE_API_URL;
  if (configured) return configured;

  /*
   * ── WHY PRODUCTION NEEDS NO API URL ──────────────────────────────────────
   * Deployed, the API is reached on the same origin as the app: the static
   * host rewrites /api/* and /health to the API server (see vercel.json), so
   * the browser only ever talks to one origin. That is deliberate rather than
   * convenient. A single origin means no CORS preflight on every mutation, no
   * third-party-cookie question if this ever grows a session, and no build
   * that has to be rebuilt because the API moved. It also means the API does
   * not need a certificate of its own, which is what makes a plain reverse
   * proxy in front of it safe to use.
   *
   * So the page's own origin is the correct answer in a build, not a fallback.
   * VITE_API_URL stays supported for the split-origin case, where it is read
   * at build time and must be a full origin.
   */
  if (import.meta.env.PROD) return window.location.origin;

  // In dev, Vite serves the app and Nest serves the API on separate ports, so
  // there is a real second origin. Fall back to the documented default from
  // .env.example rather than making a local checkout need an .env to run.
  return 'http://localhost:3000';
}

const API_ORIGIN: string = resolveApiOrigin();

/** Routes live under /api; /health does not, so callers pass a full path. */
export const API_BASE_PATH = '/api';

export type QueryValue = string | number | boolean | null | undefined;

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(path, API_ORIGIN);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      // Drop empty params entirely rather than sending `search=`, which would
      // make the server filter on an empty string.
      if (value === null || value === undefined || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, QueryValue>;
  body?: unknown;
  signal?: AbortSignal;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, signal } = options;
  const url = buildUrl(path, query);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
      body: body === undefined ? null : JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch (cause) {
    // An aborted query is React Query cancelling us, not a failure to surface.
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new NetworkError(cause);
  }

  const payload: unknown = await readJson(response);

  if (!response.ok) {
    throw toApiError(response.status, payload, new URL(url).pathname);
  }

  // The single unchecked boundary in the app: one cast, here, instead of a
  // schema validator. The contract is fixed and server-owned, so a runtime
  // validator would add a second source of truth for no behavioural gain.
  return payload as T;
}

/**
 * A downloaded file, plus the two headers that describe it.
 *
 * Both are nullable because both depend on CORS: the browser hides every
 * response header from a cross-origin read unless the server lists it in
 * `Access-Control-Expose-Headers`. This API does list them, and the download
 * still works if a proxy one day stops forwarding them, which is why the
 * caller gets null rather than an exception.
 */
export interface FileResponse {
  blob: Blob;
  /** The server's own name for the file, from Content-Disposition. */
  filename: string | null;
  /** X-Transaction-Count: the data rows the file should contain. */
  rowCount: number | null;
}

/**
 * The same fetch, the same error translation, a body read as bytes.
 *
 * ── WHY THIS EXISTS INSTEAD OF POINTING THE BROWSER AT THE URL ─────────────
 * Setting `location` or clicking a plain link to the export URL is one line
 * and gets the download for free, but it also hands every failure to the
 * browser: a 400 from the row limit would either replace the app with a page
 * of raw JSON or, with `download` set, silently save that JSON as a `.csv`.
 * Neither tells the reviewer their export did not happen. Fetching the
 * response first means a non-2xx is an ApiError on the normal path, with the
 * server's message in it, and only a real file ever reaches the disk.
 *
 * The body is NOT decoded or re-encoded here. The server owns the CSV format,
 * byte-order mark and CRLF line endings included, and a client that rebuilt
 * the text would be a second implementation of a format it does not own.
 */
export async function requestFile(
  path: string,
  options: { query?: Record<string, QueryValue>; signal?: AbortSignal } = {},
): Promise<FileResponse> {
  const { query, signal } = options;
  const url = buildUrl(path, query);

  let response: Response;
  try {
    response = await fetch(url, {
      // Accept both: the happy path is a CSV and the error path is the API's
      // JSON envelope, and a server that content-negotiates should know the
      // client can read either.
      headers: { Accept: 'text/csv, application/json' },
      ...(signal ? { signal } : {}),
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new NetworkError(cause);
  }

  if (!response.ok) {
    // An error response carries the API's JSON envelope, not a file, so it is
    // read and translated exactly as every other failed request is.
    throw toApiError(response.status, await readJson(response), new URL(url).pathname);
  }

  /*
   * `blob()` rejects if the connection breaks partway through. That is the
   * case the backend deliberately creates when a stream fails after the
   * headers are out, and treating it as a network failure here is right: the
   * file on the wire is incomplete and must not be saved.
   */
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new NetworkError(cause);
  }

  return {
    blob,
    filename: filenameFromContentDisposition(response.headers.get('Content-Disposition')),
    rowCount: parseCount(response.headers.get('X-Transaction-Count')),
  };
}

function parseCount(raw: string | null): number | null {
  if (raw === null) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Reads the body at most once and never throws on a malformed one: a broken
 * body on an error response must not mask the status code the UI branches on.
 */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
