/** Vital signs over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { recordVitals, strikeVitals } from './commands.ts';
import { readVitals } from './queries.ts';

export function vitalsRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/read', readVitals);
  write('/record', recordVitals);
  write('/strike', strikeVitals);
  return routes;
}
