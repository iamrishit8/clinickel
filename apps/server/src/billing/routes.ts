/** The price list and bills over HTTP. */
import type { IssuingPoint } from '@clinickel/core';
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { issueBill, saveService, setGstin } from './commands.ts';
import { readDayBills, readPatientBills, readPriceList } from './queries.ts';

export function billingRoutes(database: Database, auth: Auth, point: IssuingPoint) {
  const { routes, read, ask, write } = apiRoutes(database, auth);

  read('/prices', readPriceList);
  write('/services/save', saveService);
  write('/gstin', setGstin);
  ask('/day', readDayBills);
  ask('/patient', readPatientBills);
  write('/issue', issueBill(point));
  return routes;
}
