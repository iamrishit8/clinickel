/** The audit log over HTTP. Nothing here writes to it, changes it or removes from it. */
import type { Database } from '@clinickel/db';
import { Hono } from 'hono';
import type { AppEnv } from '../app.ts';
import { requireSession } from '../auth/routes.ts';
import type { Auth } from '../auth/service.ts';
import { query } from '../pipeline/command.ts';
import { checkAudit, readAudit } from './queries.ts';

export function auditRoutes(database: Database, auth: Auth) {
  const routes = new Hono<AppEnv>();

  routes.get('/entries', async (c) => {
    const { actor } = await requireSession(c, auth);
    const requestId = c.get('requestId');
    return c.json(await query(database, readAudit, { actor, input: c.req.query(), requestId }));
  });

  routes.get('/check', async (c) => {
    const { actor } = await requireSession(c, auth);
    const requestId = c.get('requestId');
    return c.json(await query(database, checkAudit, { actor, input: {}, requestId }));
  });

  return routes;
}
