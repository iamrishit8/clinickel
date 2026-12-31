import type { Database } from '@clinickel/db';
import type { Auth } from '../auth/service.ts';
import { apiRoutes } from '../api.ts';
import { addHub, readHubs, revokeHub } from './hubs.ts';

export function hubRoutes(database: Database, auth: Auth) {
  const { routes, read, write } = apiRoutes(database, auth);
  read('/list', readHubs);
  write('/add', addHub);
  write('/revoke', revokeHub);
  return routes;
}
