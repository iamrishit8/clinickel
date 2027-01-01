/** The public pages: booking a visit, and following it. Nothing here is signed in. */
import { z } from 'zod';
import { GUARDIAN_RELATIONS, NOTICE_LANGUAGES } from './consent.ts';
import { PATIENT_LANGUAGES, SEXES, type PatientLanguage } from './patients.ts';
import { mobileNumber } from './phone.ts';
import type { Wait } from './queue.ts';

const clinic = { clinicId: z.uuid() };
const date = z.iso.date('Enter a date.');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time.');
const doctorAt = { branchId: z.uuid(), staffId: z.uuid() };

export const visitClinicInput = z.strictObject(clinic);
export const visitSlotsInput = z.strictObject({ ...clinic, ...doctorAt });
export const visitCodeInput = z.strictObject({ ...clinic, phone: mobileNumber });
export const visitVerifyInput = z.strictObject({
  ...clinic,
  phone: mobileNumber,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});

export const visitBookInput = z.strictObject({
  ...clinic,
  phone: mobileNumber,
  /** Given when the code sent to this number was entered. */
  proof: z.string().max(200),
  ...doctorAt,
  date,
  time,
  fullName: z
    .string()
    .trim()
    .transform((name) => name.replace(/\s+/g, ' '))
    .pipe(z.string().min(1).max(120)),
  sex: z.enum(SEXES),
  age: z.int().min(0).max(130),
  language: z.enum(Object.keys(PATIENT_LANGUAGES) as [PatientLanguage]),
  /** The wording they agreed to. */
  noticeLanguage: z.enum(NOTICE_LANGUAGES),
  noticeVersion: z.int().positive(),
  /** Needed for a patient under 18. */
  guardian: z
    .strictObject({
      name: z.string().trim().min(1).max(120),
      relation: z.enum(GUARDIAN_RELATIONS),
    })
    .nullable(),
});

export const visitStatusInput = z.strictObject({ ...clinic, visitId: z.uuid() });

export interface VisitBranch {
  id: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  /** Only those who take bookings online. */
  doctors: { staffId: string; name: string }[];
}

export interface VisitClinic {
  name: string;
  branches: VisitBranch[];
}

/** Only days with a free time. */
export interface VisitSlots {
  days: { date: string; times: string[] }[];
}

export type VisitVerifyResult =
  { status: 'verified'; proof: string } | { status: 'wrong_code' | 'expired' };

/**
 * One booking or token, as whoever holds its link sees it. It names no patient, and says nothing
 * of why anyone is called first.
 */
export interface VisitStatus {
  clinicName: string;
  branch: { id: string; name: string; phone: string };
  doctor: string;
  date: string;
  /** The booked time. Null for someone who walked in. */
  time: string | null;
  state: 'booked' | 'token' | 'cancelled' | 'missed' | 'past';
  token: {
    number: number;
    status: 'waiting' | 'vitals' | 'ready' | 'consulting' | 'done' | 'left';
    /** Waiting patients to be called first. Null once called. */
    ahead: number | null;
    /** The token with the doctor now. */
    nowSeeing: number | null;
    wait: Wait | null;
  } | null;
  /** The clinic has not been heard from lately, so the token may have moved on. */
  behind: boolean;
  /** When what is shown was last known to be true. */
  asOf: string | null;
}

/** For the staff app: where the public pages are. */
export interface PublicSite {
  clinicId: string;
  /** Empty for this same address; null where patients cannot reach any. */
  url: string | null;
}
