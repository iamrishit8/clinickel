import type { Database } from '@clinickel/db';
import type { Auth } from '../auth/service.ts';
import { apiRoutes } from '../api.ts';
import type { HubMachine } from '../hub/machine.ts';
import { readHealth } from './health.ts';
import { addHub, readHubs, revokeHub } from './hubs.ts';

export function hubRoutes(database: Database, auth: Auth, machine: HubMachine | undefined) {
  const { routes, read, write } = apiRoutes(database, auth);
  read('/health', readHealth(machine));
  read('/list', readHubs);
  write('/add', addHub);
  write('/revoke', revokeHub);
  return routes;
}
