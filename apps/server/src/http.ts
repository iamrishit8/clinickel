import { AppError } from '@clinickel/core';
import type { Context } from 'hono';

/**
 * The body of a write. Only JSON is taken: another site's page cannot send it
 * here without the browser asking first, which we never allow.
 */
export async function jsonBody(c: Context): Promise<unknown> {
  if (!c.req.header('content-type')?.startsWith('application/json')) {
    throw new AppError('bad_request', 'The request could not be processed.');
  }
  try {
    return await c.req.json();
  } catch {
    throw new AppError('bad_request', 'The request could not be processed.');
  }
}
