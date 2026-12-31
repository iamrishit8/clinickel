import type { Permission } from '../permissions.ts';
import type { StaffRole } from '../people.ts';

const desk: readonly StaffRole[] = ['owner', 'doctor', 'receptionist'];
const lookUp: readonly StaffRole[] = [...desk, 'lab'];

export const PATIENT_PERMISSIONS = {
  /** By name or number, including the look for an existing record before registering. */
  search: { action: 'patient.search', roles: lookUp },
  read: { action: 'patient.read', roles: lookUp },
  register: { action: 'patient.register', roles: desk },
  update: { action: 'patient.update', roles: desk },
  /** A wrong merge shows one person's history as another's, so the desk may not do it. */
  merge: { action: 'patient.merge', roles: ['owner', 'doctor'] },
  unmerge: { action: 'patient.unmerge', roles: ['owner', 'doctor'] },
} satisfies Record<string, Permission>;
