/** The clinic, its staff and its devices over HTTP. */
import type { Database } from '@clinickel/db';
import { apiRoutes } from '../api.ts';
import type { Auth } from '../auth/service.ts';
import {
  addBranch,
  addStaff,
  renameClinic,
  resetSecondFactor,
  revokeDevice,
  updateBranch,
  updateStaff,
} from './commands.ts';
import { listDevices, listStaff, readClinic } from './queries.ts';
import { readSetup, setDoctorProfile, setLetterhead, setOpeningHours } from './setup.ts';

export function identityRoutes(database: Database, auth: Auth) {
  const { routes, read, write } = apiRoutes(database, auth);

  read('/clinic', readClinic);
  read('/staff', listStaff);
  read('/devices', listDevices);
  read('/setup', readSetup);
  write('/set-opening-hours', setOpeningHours);
  write('/set-doctor-profile', setDoctorProfile);
  write('/set-letterhead', setLetterhead);
  write('/rename-clinic', renameClinic);
  write('/add-branch', addBranch);
  write('/update-branch', updateBranch);
  write('/add-staff', addStaff);
  write('/update-staff', updateStaff);
  write('/revoke-device', revokeDevice);
  write('/reset-second-factor', resetSecondFactor);
  return routes;
}
