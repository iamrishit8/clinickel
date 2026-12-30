import { AppError } from '../errors.ts';
import type { StaffRole } from '../people.ts';

interface Member {
  roles: readonly StaffRole[];
  registrationNumber: string | null;
  active: boolean;
}

/** A prescription must carry its doctor's registration number. */
export function checkMember({ roles, registrationNumber }: Member): void {
  if (roles.includes('doctor') && !registrationNumber) {
    const message = 'A doctor needs a registration number.';
    throw new AppError('validation_failed', message, {
      issues: [{ path: 'registrationNumber', message }],
    });
  }
}

const isWorkingOwner = ({ active, roles }: Member) => active && roles.includes('owner');

/** A clinic with no owner could never be managed again. */
export function checkOwnerRemains(before: Member, after: Member, otherOwners: number): void {
  if (isWorkingOwner(before) && !isWorkingOwner(after) && otherOwners === 0) {
    throw new AppError('conflict', 'The clinic needs at least one owner. Add another owner first.');
  }
}

export function checkBranchRemains(closing: boolean, otherOpenBranches: number): void {
  if (closing && otherOpenBranches === 0) {
    throw new AppError('conflict', 'The clinic needs at least one open branch.');
  }
}
