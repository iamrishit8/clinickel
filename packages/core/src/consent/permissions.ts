import type { StaffRole } from '../people.ts';
import type { Permission } from '../permissions.ts';

const desk: readonly StaffRole[] = ['owner', 'doctor', 'receptionist'];

export const CONSENT_PERMISSIONS = {
  /** A lab must be able to see what a patient agreed to before using their details. */
  read: { action: 'consent.read', roles: [...desk, 'lab'] },
  record: { action: 'consent.record', roles: desk },
  withdraw: { action: 'consent.withdraw', roles: desk },
} satisfies Record<string, Permission>;
