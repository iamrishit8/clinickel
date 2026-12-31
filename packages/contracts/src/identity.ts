/** Clinics, branches and the people who work in them. */
import { z } from 'zod';
import { contactNumber, mobileNumber } from './phone.ts';
import { STAFF_ROLES } from './roles.ts';

const text = (max: number) => z.string().trim().min(1, 'This is needed.').max(max);

const branchDetails = z.strictObject({
  name: text(100),
  address: text(300),
  city: text(100),
  state: text(100),
  pinCode: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.'),
  phone: contactNumber,
});

/** Roles without repeats, in the order of `STAFF_ROLES`, so that equal sets look equal. */
const roles = z
  .array(z.enum(STAFF_ROLES))
  .min(1, 'Choose at least one role.')
  .transform((chosen) => STAFF_ROLES.filter((role) => chosen.includes(role)));

/** Every branch, including ones opened later, or only those named. */
const branchAccess = z.union([
  z.literal('all'),
  z
    .array(z.uuid())
    .min(1, 'Choose at least one branch.')
    .transform((ids) => [...new Set(ids)].sort()),
]);

const person = z.strictObject({
  fullName: text(120),
  phone: mobileNumber,
  /** Medical council registration, printed on prescriptions. */
  registrationNumber: text(60).nullable().default(null),
});

export const createClinicInput = z.strictObject({
  name: text(150),
  branch: branchDetails,
  /** Becomes the owner, and also a doctor if they see patients. */
  owner: person.extend({ isDoctor: z.boolean() }),
});

export const renameClinicInput = z.strictObject({ name: text(150) });

export const addBranchInput = branchDetails;

export const updateBranchInput = branchDetails.extend({
  branchId: z.uuid(),
  /** A branch is closed, never deleted: records point to it. */
  active: z.boolean(),
});

export const addStaffInput = person.extend({ roles, branches: branchAccess.default('all') });

/** The whole of a membership as it should now be. */
export const updateStaffInput = person.extend({
  staffId: z.uuid(),
  roles,
  branches: branchAccess,
  active: z.boolean(),
});

export const revokeDeviceInput = z.strictObject({ deviceId: z.uuid() });

export const resetSecondFactorInput = z.strictObject({ staffId: z.uuid() });
