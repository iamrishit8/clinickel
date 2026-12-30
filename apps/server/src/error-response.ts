import type { ErrorCode, ErrorResponse } from '@clinickel/contracts';
import { AppError } from '@clinickel/core';
import { HTTPException } from 'hono/http-exception';

const STATUS = {
  bad_request: 400,
  validation_failed: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unavailable: 503,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

/** Errors raised by Hono and its middleware, such as malformed bodies. */
function fromHttpException(error: HTTPException): AppError {
  const code =
    (Object.keys(STATUS) as ErrorCode[]).find((key) => STATUS[key] === error.status) ??
    (error.status < 500 ? 'bad_request' : 'internal');
  return new AppError(code, 'The request could not be processed.');
}

export function toErrorResponse(error: unknown, requestId: string) {
  const known =
    error instanceof AppError
      ? error
      : error instanceof HTTPException
        ? fromHttpException(error)
        : new AppError('internal', 'Something went wrong. Please try again.');
  const body: ErrorResponse = {
    error: {
      code: known.code,
      message: known.message,
      requestId,
      ...(known.issues ? { issues: known.issues } : {}),
    },
  };
  return { status: STATUS[known.code], body };
}
