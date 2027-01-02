/**
 * The routes of a module: each needs a session, and goes through the pipeline that authorises and
 * audits it.
 */
import { AppError } from '@clinickel/core';
import type { Database } from '@clinickel/db';
import { Hono, type Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from './app.ts';
import { requireSession } from './auth/routes.ts';
import type { Auth } from './auth/service.ts';
import { jsonBody } from './http.ts';
import { execute, query, type Command, type Json, type Query } from './pipeline/command.ts';

export function apiRoutes(database: Database, auth: Auth) {
  const routes = new Hono<AppEnv>();

  async function answer<Schema extends z.ZodType, Result>(
    c: Context<AppEnv>,
    definition: Query<Schema, Result>,
    input: () => Promise<unknown>,
    inUse = true,
  ) {
    const { actor } = await requireSession(c, auth, inUse);
    const requestId = c.get('requestId');
    const request = { actor, input: await input(), requestId };
    return c.json((await query(database, definition, request)) as object);
  }

  return {
    routes,
    read: <Schema extends z.ZodType, Result>(path: string, definition: Query<Schema, Result>) =>
      routes.get(path, (c) => answer(c, definition, () => Promise.resolve({}))),
    /** A read the app makes by itself, which so must not hold off the idle limit. */
    poll: <Schema extends z.ZodType, Result>(path: string, definition: Query<Schema, Result>) =>
      routes.get(path, (c) => answer(c, definition, () => Promise.resolve({}), false)),
    /** A read whose question holds personal details, which do not belong in an address. */
    ask: <Schema extends z.ZodType, Result>(path: string, definition: Query<Schema, Result>) =>
      routes.post(path, (c) => answer(c, definition, () => jsonBody(c))),
    write: <Schema extends z.ZodType, Result extends Json>(
      path: string,
      command: Command<Schema, Result>,
    ) =>
      routes.post(path, async (c) => {
        const { actor } = await requireSession(c, auth);
        // A device sends waiting entries later, when someone else may have signed in on it.
        const madeBy = c.req.header('x-clinickel-staff');
        if (madeBy && (actor.kind !== 'staff' || actor.staffId !== madeBy)) {
          throw new AppError('unauthenticated', 'Please sign in.');
        }
        const idempotencyKey = c.req.header('idempotency-key');
        if (!idempotencyKey) {
          throw new AppError('bad_request', 'The request could not be processed.');
        }
        const result = await execute(database, command, {
          actor,
          input: await jsonBody(c),
          idempotencyKey,
          requestId: c.get('requestId'),
        });
        return c.json({ result });
      }),
  };
}
