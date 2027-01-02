/** Photos of paper over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import type { ReferenceFor } from '../prescribing/reference.ts';
import { keepPage, listPages, readPage } from './pages.ts';
import type { ReaderFor } from './reader.ts';
import { askReading } from './reading.ts';
import { setAsidePage, usePage } from './review.ts';

export function paperRoutes(
  database: Database,
  auth: Auth,
  readers: ReaderFor,
  referenceFor: ReferenceFor,
) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/list', listPages(readers, referenceFor));
  ask('/page', readPage);
  write('/keep', keepPage);
  write('/read', askReading(readers));
  write('/use', usePage);
  write('/set-aside', setAsidePage);
  return routes;
}
