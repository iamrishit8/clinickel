export { STAFF_ROLES, type StaffRole } from '@clinickel/contracts';

export const SEXES = ['female', 'male', 'other'] as const;
export type Sex = (typeof SEXES)[number];
