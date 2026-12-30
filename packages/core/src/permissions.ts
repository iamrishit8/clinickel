import { AppError } from './errors.ts';
import type { StaffRole } from './people.ts';

/**
 * Who is acting, taken from the signed-in session or the server itself, never
 * from request input. `staffId` is the person's membership of this clinic, and
 * `roles` are all the roles it has. `system` is work nobody is
 * signed in for, such as jobs.
 */
export type Actor =
  | { kind: 'staff'; clinicId: string; staffId: string; roles: readonly StaffRole[] }
  | { kind: 'system'; clinicId: string };

/** One action and who may do it. Anyone not named is refused. */
export interface Permission {
  /** `subject.verb`, such as `patient.register`. Also recorded in the audit log. */
  action: string;
  roles: readonly StaffRole[];
  /** Whether the server may do this with nobody signed in. */
  system?: boolean;
}

export function isAllowed(actor: Actor, permission: Permission): boolean {
  return actor.kind === 'system'
    ? permission.system === true
    : actor.roles.some((role) => permission.roles.includes(role));
}

export function authorise(actor: Actor, permission: Permission): void {
  if (!isAllowed(actor, permission)) {
    throw new AppError('forbidden', 'You do not have permission to do this.');
  }
}
