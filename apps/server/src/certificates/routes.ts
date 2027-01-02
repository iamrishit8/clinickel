/** Certificates and referral letters over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { cancelCertificate, issueCertificate } from './commands.ts';
import { readCertificates } from './queries.ts';

export function certificateRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/read', readCertificates);
  write('/issue', issueCertificate);
  write('/cancel', cancelCertificate);
  return routes;
}
