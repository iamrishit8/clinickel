/** Prescriptions over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { readPrescriptions, savePrescription } from './prescriptions.ts';
import { readHabits, removeTemplate, saveTemplate } from './templates.ts';

export function prescriptionRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/read', readPrescriptions);
  write('/save', savePrescription);
  ask('/habits', readHabits);
  write('/templates/save', saveTemplate);
  write('/templates/remove', removeTemplate);
  return routes;
}
