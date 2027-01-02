import type { StaffRole } from '../people.ts';
import type { Permission } from '../permissions.ts';

const counter: readonly StaffRole[] = ['owner', 'receptionist'];

export const INSURANCE_PERMISSIONS = {
  /** Policies and where claims stand. The diagnosis is kept from those who may not print it. */
  readClaims: { action: 'claim.read', roles: [...counter, 'accountant', 'doctor'] },
  savePolicies: { action: 'policy.save', roles: counter },
  prepareClaims: { action: 'claim.prepare', roles: counter },
  updateClaims: { action: 'claim.update', roles: [...counter, 'accountant'] },
  /** What of the clinical record goes to an insurer is for a doctor to choose. */
  releaseToClaims: { action: 'claim.release', roles: ['doctor'] },
  /** The pack carries the papers a doctor released, so not for the books alone. */
  printClaims: { action: 'claim.print', roles: [...counter, 'doctor'] },
} satisfies Record<string, Permission>;
