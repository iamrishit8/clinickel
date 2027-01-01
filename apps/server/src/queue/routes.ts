/** The day's queue over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { checkIn, moveToken } from './commands.ts';
import { readQueue } from './queries.ts';

export function queueRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/day', readQueue);
  write('/check-in', checkIn);
  write('/move', moveToken);
  return routes;
}
