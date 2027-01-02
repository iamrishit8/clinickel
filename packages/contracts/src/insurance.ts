/** Insurance paperwork: a patient's policies, claims on their bills, and what goes with them. */
import { z } from 'zod';
import type { BillDocument, BillLine, BillSheet } from './billing.ts';
import type { Certificate } from './certificates.ts';
import type { SignedPrescription } from './prescriptions.ts';
import type { Sex } from './patients.ts';

export const HOLDER_RELATIONS = ['self', 'spouse', 'child', 'parent', 'other'] as const;
export type HolderRelation = (typeof HOLDER_RELATIONS)[number];

export const CLAIM_STATUSES = [
  'prepared',
  'submitted',
  'query',
  'approved',
  'rejected',
  'paid',
  'withdrawn',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const MAX_INSURER_NAME = 100;
export const MAX_POLICY_NUMBER = 60;
export const MAX_CLAIM_NOTE = 300;
export const MAX_DIAGNOSIS = 300;
export const MAX_CLAIM_BILLS = 20;

const name = z.string().trim().min(2).max(MAX_INSURER_NAME);
const number = z.string().trim().min(1).max(MAX_POLICY_NUMBER);

export const savePolicyInput = z.strictObject({
  /** Absent to add one. */
  policyId: z.uuid().optional(),
  patientId: z.uuid(),
  insurer: name,
  /** The administrator that handles claims for the insurer, if there is one. */
  tpa: name.nullable(),
  policyNumber: number,
  /** The number on the health card. */
  memberId: number.nullable(),
  holderName: name,
  /** What the patient is to the holder. */
  relation: z.enum(HOLDER_RELATIONS),
  /** For a group policy through work. */
  employer: name.nullable(),
  validFrom: z.iso.date().nullable(),
  validTo: z.iso.date().nullable(),
  active: z.boolean(),
});
export type SavePolicyInput = z.infer<typeof savePolicyInput>;

export const prepareClaimInput = z.strictObject({
  patientId: z.uuid(),
  policyId: z.uuid(),
  billIds: z.array(z.uuid()).min(1).max(MAX_CLAIM_BILLS),
});

export const claimStatusInput = z.strictObject({
  claimId: z.uuid(),
  /** The status shown when this was chosen, so that one entry is not made over another unseen. */
  seen: z.enum(CLAIM_STATUSES),
  status: z.enum(CLAIM_STATUSES),
  /** Absent means today. */
  date: z.iso.date().optional(),
  amountPaise: z.int().min(0).optional(),
  reference: number.optional(),
  note: z.string().trim().min(3).max(MAX_CLAIM_NOTE).optional(),
});
export type ClaimStatusInput = z.infer<typeof claimStatusInput>;

export const claimInput = z.strictObject({ claimId: z.uuid() });

export const releaseInput = z.strictObject({
  claimId: z.uuid(),
  diagnosis: z.string().trim().min(2).max(MAX_DIAGNOSIS).nullable(),
  prescriptionIds: z.array(z.uuid()).max(30),
  certificateIds: z.array(z.uuid()).max(30),
});

/** A policy as a claim keeps it. */
export interface ClaimPolicy {
  insurer: string;
  tpa: string | null;
  policyNumber: string;
  memberId: string | null;
  holderName: string;
  relation: HolderRelation;
  employer: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export interface Policy extends ClaimPolicy {
  id: string;
  patientId: string;
  active: boolean;
}

/** `not_checked`: the policy's dates are not both recorded. */
export type PolicyCover = 'inside' | 'outside' | 'not_checked';

export interface ClaimedBill {
  id: string;
  number: string;
  date: string;
  totalPaise: number;
  /** Cancelled by credit note since. */
  cancelled: boolean;
  cover: PolicyCover;
}

export interface ClaimEvent {
  status: ClaimStatus;
  date: string;
  amountPaise: number | null;
  reference: string | null;
  note: string | null;
  by: string | null;
  at: string;
}

export interface ClaimRelease {
  by: string | null;
  at: string;
  /** Null also for a reader who may not see it. */
  diagnosis: string | null;
  prescriptions: number;
  certificates: number;
}

export interface Claim {
  id: string;
  patientId: string;
  patientName: string | null;
  preparedAt: string;
  preparedBy: string | null;
  policy: ClaimPolicy;
  bills: ClaimedBill[];
  claimedPaise: number;
  status: ClaimStatus;
  /** Oldest first. */
  history: ClaimEvent[];
  /** Present once a doctor has released something to it. */
  release: ClaimRelease | null;
}

export interface PatientInsurance {
  today: string;
  policies: Policy[];
  /** Latest first. */
  claims: Claim[];
  /** Bills neither cancelled nor held by a claim. */
  claimable: ClaimedBill[];
}

export interface OpenClaims {
  today: string;
  /** Claims not yet paid or withdrawn, latest first. */
  claims: Claim[];
}

export interface ReleaseChoices {
  diagnosis: string | null;
  prescriptions: {
    id: string;
    date: string;
    doctor: string;
    medicines: string[];
    chosen: boolean;
  }[];
  certificates: {
    id: string;
    date: string;
    kind: Certificate['content']['kind'];
    chosen: boolean;
  }[];
}

export interface PackBill {
  id: string;
  number: string;
  date: string;
  document: BillDocument;
  sheet: BillSheet;
  lines: BillLine[];
  totalPaise: number;
  discountPaise: number;
  /** Received against it, UPI still to verify included. */
  paidPaise: number;
}

/** Everything printed for one claim, from the records as they stand. */
export interface ClaimPack {
  claim: Claim;
  clinicName: string;
  patient: {
    name: string;
    sex: Sex;
    dateOfBirth: string | null;
    dateOfBirthEstimated: boolean;
    phone: string;
  };
  bills: PackBill[];
  /** The doctor who released the papers; null until one has. */
  doctor: { name: string; registrationNumber: string | null } | null;
  diagnosis: string | null;
  prescriptions: SignedPrescription[];
  certificates: Certificate[];
  /** Released papers since replaced, withdrawn or cancelled, which are not printed. */
  leftOut: number;
}
