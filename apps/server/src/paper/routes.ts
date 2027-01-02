/** Photos of paper over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { keepPage, listPages, readPage } from './pages.ts';
import type { ReaderFor } from './reader.ts';
import { askReading } from './reading.ts';

export function paperRoutes(database: Database, auth: Auth, readers: ReaderFor) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/list', listPages(readers));
  ask('/page', readPage);
  write('/keep', keepPage);
  write('/read', askReading(readers));
  return routes;
}
