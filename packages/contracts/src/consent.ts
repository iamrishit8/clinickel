/** Recording and withdrawing what a patient agreed to. */
import { z } from 'zod';
import { PATIENT_LANGUAGES, type PatientLanguage } from './patients.ts';

export const CONSENT_PURPOSES = ['care', 'messages', 'record_sharing', 'promotions'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const CONSENT_DECISIONS = ['given', 'withdrawn'] as const;
export type ConsentDecision = (typeof CONSENT_DECISIONS)[number];

/** `online` is a patient agreeing for themselves on the public booking page. */
export const CONSENT_METHODS = ['verbal', 'written', 'online'] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export const GUARDIAN_RELATIONS = ['mother', 'father', 'legal_guardian'] as const;
export type GuardianRelation = (typeof GUARDIAN_RELATIONS)[number];

/** The languages the written wording exists in. */
export const NOTICE_LANGUAGES = ['en', 'hi'] as const;
export type NoticeLanguage = (typeof NOTICE_LANGUAGES)[number];

export type AgeGroup = 'adult' | 'minor' | 'unknown';

/** `renew`: it was agreed, but by someone who may no longer decide, so it cannot be relied on. */
export type ConsentState = 'not_recorded' | 'given' | 'withdrawn' | 'renew';

const guardian = z.strictObject({
  name: z.string().trim().min(1).max(120),
  relation: z.enum(GUARDIAN_RELATIONS),
});

const decision = {
  patientId: z.uuid(),
  purpose: z.enum(CONSENT_PURPOSES),
  /** The language the patient or guardian was told in. */
  language: z.enum(Object.keys(PATIENT_LANGUAGES) as [PatientLanguage]),
  /** What staff can record. */
  method: z.enum(['verbal', 'written']),
  /** Null when the patient decides for themselves. */
  guardian: guardian.nullable(),
};

export const recordConsentInput = z.strictObject({
  ...decision,
  /** Which written wording was on screen, to be read out or explained. */
  noticeLanguage: z.enum(NOTICE_LANGUAGES),
  noticeVersion: z.int().positive(),
});

export const withdrawConsentInput = z.strictObject(decision);

export interface ConsentEntry {
  id: string;
  purpose: ConsentPurpose;
  decision: ConsentDecision;
  language: PatientLanguage;
  /** Null for a withdrawal, which is told no wording. */
  notice: { language: NoticeLanguage; version: number } | null;
  method: ConsentMethod;
  guardian: { name: string; relation: GuardianRelation } | null;
  recordedAt: string;
  recordedBy: string | null;
}

export interface ConsentOverview {
  age: AgeGroup;
  purposes: { purpose: ConsentPurpose; state: ConsentState }[];
  /** Newest first. */
  history: ConsentEntry[];
}
