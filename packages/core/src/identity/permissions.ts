import { STAFF_ROLES } from '../people.ts';
import type { Permission } from '../permissions.ts';

const ownerOnly = (action: string): Permission => ({ action, roles: ['owner'] });

export const IDENTITY_PERMISSIONS = {
  /** Done when a clinic signs up, before anyone belongs to it. */
  createClinic: { action: 'clinic.create', roles: [], system: true },
  renameClinic: ownerOnly('clinic.rename'),
  readClinic: { action: 'clinic.read', roles: STAFF_ROLES },
  addBranch: ownerOnly('branch.add'),
  updateBranch: ownerOnly('branch.update'),
  addStaff: ownerOnly('staff.add'),
  updateStaff: ownerOnly('staff.update'),
  /** Includes everyone's phone number. */
  listStaff: ownerOnly('staff.list'),
  setHours: ownerOnly('hours.set'),
  setDoctorProfile: ownerOnly('doctor.set_profile'),
  setLetterhead: ownerOnly('letterhead.set'),
  listDevices: ownerOnly('device.list'),
  /** Signs the device out and stops PINs working on it. */
  revokeDevice: ownerOnly('device.revoke'),
  resetSecondFactor: ownerOnly('second_factor.reset'),
} satisfies Record<string, Permission>;
