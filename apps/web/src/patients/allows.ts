import type { Permission, StaffRole } from '@clinickel/core';

/** What to offer. The hub decides again for every request. */
export const allows = (roles: readonly StaffRole[], permission: Permission) =>
  roles.some((role) => permission.roles.includes(role));
