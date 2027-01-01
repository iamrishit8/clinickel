/** The medicine catalogue over HTTP. */
import type { DrugCatalogue } from '@clinickel/adapters';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { medicineOperations } from './medicines.ts';
import { referenceFor } from './reference.ts';

export function medicineRoutes(database: Database, auth: Auth, drugs: DrugCatalogue | undefined) {
  const { routes, ask, write } = apiRoutes(database, auth);
  const medicines = medicineOperations(referenceFor(drugs));

  ask('/search', medicines.search);
  ask('/own', medicines.list);
  write('/add', medicines.add);
  write('/remove', medicines.remove);
  return routes;
}
