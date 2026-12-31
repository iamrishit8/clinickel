/** Consent over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { recordConsent, withdrawConsent } from './commands.ts';
import { readConsent } from './queries.ts';

export function consentRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/overview', readConsent);
  write('/record', recordConsent);
  write('/withdraw', withdrawConsent);
  return routes;
}
