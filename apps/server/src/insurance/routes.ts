/** Insurance policies, claims and their papers over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import { prepareClaim, releaseToClaim, savePolicy, setClaimStatus } from './commands.ts';
import {
  readClaimPack,
  readOpenClaims,
  readPatientInsurance,
  readReleaseChoices,
} from './queries.ts';

export function insuranceRoutes(database: Database, auth: Auth) {
  const { routes, ask, write } = apiRoutes(database, auth);

  ask('/patient', readPatientInsurance);
  ask('/open', readOpenClaims);
  ask('/choices', readReleaseChoices);
  ask('/pack', readClaimPack);
  write('/policies/save', savePolicy);
  write('/prepare', prepareClaim);
  write('/status', setClaimStatus);
  write('/release', releaseToClaim);
  return routes;
}
