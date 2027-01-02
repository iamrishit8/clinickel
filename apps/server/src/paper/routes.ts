/** Photos of paper over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { keepPage, listPages, readPage } from './pages.ts';

export function paperRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/list', listPages);
  ask('/page', readPage);
  write('/keep', keepPage);
  return routes;
}
