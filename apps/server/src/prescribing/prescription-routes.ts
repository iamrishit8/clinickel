/** Prescriptions over HTTP. */
import type { DrugCatalogue } from '@clinickel/adapters';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { readPrescriptions, savePrescription } from './prescriptions.ts';
import { referenceFor } from './reference.ts';
import { safetyOperations } from './safety.ts';
import { signingOperations } from './sign.ts';
import { readHabits, removeTemplate, saveTemplate } from './templates.ts';

export function prescriptionRoutes(
  database: Database,
  auth: Auth,
  drugs: DrugCatalogue | undefined,
) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/read', readPrescriptions);
  write('/save', savePrescription);
  const reference = referenceFor(drugs);
  ask('/check', safetyOperations(reference).check);
  write('/sign', signingOperations(reference).sign);
  ask('/habits', readHabits);
  write('/templates/save', saveTemplate);
  write('/templates/remove', removeTemplate);
  return routes;
}
