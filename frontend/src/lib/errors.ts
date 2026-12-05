import type { ApiErrorPayload } from '../api/types';

export const HTTP_NOT_FOUND = 404;
export const HTTP_CONFLICT = 409;

/**
 * A non-2xx response, normalised. `messages` is always an array because
 * class-validator returns one message per failed rule, and a form needs all of
 * them, not just the first.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly messages: string[];
  readonly errorName: string | null;
  readonly path: string | null;

  constructor(args: {
    statusCode: number;
    messages: string[];
    errorName?: string | null;
    path?: string | null;
  }) {
    super(args.messages[0] ?? `Request failed with status ${args.statusCode}`);
    this.name = 'ApiError';
    this.statusCode = args.statusCode;
    this.messages = args.messages;
    this.errorName = args.errorName ?? null;
    this.path = args.path ?? null;
  }

  get isConflict(): boolean {
    return this.statusCode === HTTP_CONFLICT;
  }

  get isNotFound(): boolean {
    return this.statusCode === HTTP_NOT_FOUND;
  }
}

/** The request never produced a response: server down, DNS, offline, CORS. */
export class NetworkError extends Error {
  // Error already declares `cause`; narrowing it here keeps the original
  // failure (a TypeError from fetch, usually) attached for debugging.
  override readonly cause: unknown;

  constructor(cause: unknown) {
    super('Could not reach the server. Check that the API is running.');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** True only for a 409 from an approve/reject that someone else already decided. */
export function isConflictError(error: unknown): error is ApiError {
  return isApiError(error) && error.isConflict;
}

export function isNotFoundError(error: unknown): error is ApiError {
  return isApiError(error) && error.isNotFound;
}

/** Everything the UI renders goes through here, so no error path is untyped. */
export function getErrorMessages(error: unknown): string[] {
  if (isApiError(error)) return error.messages;
  if (error instanceof Error) return [error.message];
  return ['Something went wrong.'];
}

export function getErrorMessage(error: unknown): string {
  return getErrorMessages(error).join(' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Narrows an unknown parsed body to the documented error payload. Anything that
 * does not match (a proxy's HTML error page, for instance) is reported with the
 * HTTP status instead of being mistaken for a validation message.
 */
export function toApiError(status: number, body: unknown, fallbackPath: string): ApiError {
  if (!isRecord(body)) {
    return new ApiError({ statusCode: status, messages: [], path: fallbackPath });
  }

  const payload = body as Partial<ApiErrorPayload>;
  const raw = payload.message;
  const messages =
    typeof raw === 'string'
      ? [raw]
      : Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === 'string')
        : [];

  return new ApiError({
    // Trust the transport status over the body: the body is advisory.
    statusCode: status,
    messages,
    errorName: typeof payload.error === 'string' ? payload.error : null,
    path: typeof payload.path === 'string' ? payload.path : fallbackPath,
  });
}
