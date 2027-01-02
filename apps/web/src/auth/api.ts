/** Talking to the hub. Cookies go by themselves; nothing secret is kept by the app. */
import type { ErrorCode, ErrorResponse } from '@clinickel/contracts';
import { newId } from '@clinickel/core';

const TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  override readonly name = 'ApiError';
  /** `unreachable` when no proper answer came. */
  readonly code: ErrorCode | 'unreachable';

  constructor(code: ErrorCode | 'unreachable') {
    super(code);
    this.code = code;
  }
}

async function call<Result>(path: string, init: RequestInit): Promise<Result> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(path, {
      ...init,
      cache: 'no-store',
      signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.json();
  } catch {
    throw new ApiError('unreachable');
  }
  if (response.ok) return body as Result;
  throw new ApiError((body as Partial<ErrorResponse>).error?.code ?? 'internal');
}

export const get = <Result>(path: string) => call<Result>(path, {});

/**
 * `key` is repeated when the same write is sent again, so that it is made only once. `staffId` is
 * who the write was made by: the hub refuses it if someone else is signed in by the time it arrives.
 */
export const post = <Result>(
  path: string,
  body: unknown,
  key = newId(),
  staffId?: string,
  /** For a request that takes longer than most to answer. */
  waitMs = TIMEOUT_MS,
) =>
  call<Result>(path, {
    method: 'POST',
    signal: AbortSignal.timeout(waitMs),
    // Not `randomUUID`, which plain HTTP lacks.
    headers: {
      'content-type': 'application/json',
      'idempotency-key': key,
      ...(staffId && { 'x-clinickel-staff': staffId }),
    },
    body: JSON.stringify(body),
  });
