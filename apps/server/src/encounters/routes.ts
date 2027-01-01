/** The clinical summary over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { addClinicalEntry, endClinicalEntry, saveVisitNote } from './commands.ts';
import { readClinicalSummary, readVisitNotes } from './queries.ts';

export function clinicalRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/summary', readClinicalSummary);
  write('/add', addClinicalEntry);
  write('/end', endClinicalEntry);
  ask('/notes', readVisitNotes);
  write('/save-note', saveVisitNote);
  return routes;
}
