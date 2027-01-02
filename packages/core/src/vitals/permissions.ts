import type { Permission } from '../permissions.ts';

/**
 * Vital signs are measured at the desk or by the doctor, so both record and see them. Unlike
 * notes, they say nothing about what is wrong with a person.
 */
export const VITALS_PERMISSIONS = {
  read: { action: 'vitals.read', roles: ['doctor', 'receptionist'] },
  record: { action: 'vitals.record', roles: ['doctor', 'receptionist'] },
  strike: { action: 'vitals.strike', roles: ['doctor', 'receptionist'] },
} satisfies Record<string, Permission>;
