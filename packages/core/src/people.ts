export const STAFF_ROLES = [
  'owner',
  'doctor',
  'receptionist',
  'pharmacist',
  'lab',
  'accountant',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const SEXES = ['female', 'male', 'other'] as const;
export type Sex = (typeof SEXES)[number];
