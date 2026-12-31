/** Patients over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import {
  mergePatients,
  recordOfflineViews,
  registerPatient,
  unmergePatient,
  updatePatient,
} from './commands.ts';
import { findExisting, findPatients, readPatient } from './queries.ts';

export function patientRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/search', findPatients);
  ask('/existing', findExisting);
  ask('/profile', readPatient);
  write('/register', registerPatient);
  write('/update', updatePatient);
  write('/merge', mergePatients);
  write('/unmerge', unmergePatient);
  write('/viewed', recordOfflineViews);
  return routes;
}
