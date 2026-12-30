/** What a person may be in a clinic. One person can hold several, as an owner who also sees patients does. */
export const STAFF_ROLES = [
  'owner',
  'doctor',
  'receptionist',
  'pharmacist',
  'lab',
  'accountant',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
