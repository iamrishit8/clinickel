/** Medical and fitness certificates and referral letters, and what their code confirms. */
import { z } from 'zod';
import type { PrescriptionSheet } from './prescriptions.ts';

export const CERTIFICATE_KINDS = ['medical', 'fitness', 'referral'] as const;
export type CertificateKind = (typeof CERTIFICATE_KINDS)[number];

export const MAX_ILLNESS = 200;
export const MAX_PURPOSE = 120;
export const MAX_FINDINGS = 1000;
export const MAX_REFERRED_TO = 160;
export const MAX_REFERRAL_REASON = 500;
export const MAX_HISTORY = 2000;
export const MAX_REMARKS = 500;
export const MAX_CANCEL_REASON = 200;

const needed = (max: number) => z.string().trim().min(2).max(max);
const text = (max: number) => z.string().trim().max(max);
const day = z.iso.date();

export const certificateContent = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('medical'),
    illness: needed(MAX_ILLNESS),
    restFrom: day,
    restTo: day,
    remarks: text(MAX_REMARKS),
  }),
  z.strictObject({
    kind: z.literal('fitness'),
    purpose: needed(MAX_PURPOSE),
    fitFrom: day,
    findings: text(MAX_FINDINGS),
    remarks: text(MAX_REMARKS),
  }),
  z.strictObject({
    kind: z.literal('referral'),
    to: needed(MAX_REFERRED_TO),
    urgent: z.boolean(),
    reason: needed(MAX_REFERRAL_REASON),
    history: text(MAX_HISTORY),
    remarks: text(MAX_REMARKS),
  }),
]);
export type CertificateContent = z.infer<typeof certificateContent>;

export const issueCertificateInput = z.strictObject({
  patientId: z.uuid(),
  content: certificateContent,
});

export const cancelCertificateInput = z.strictObject({
  certificateId: z.uuid(),
  reason: needed(MAX_CANCEL_REASON),
});

/** The secret the printed code carries. Knowing it is what lets someone check the paper. */
export const CERTIFICATE_CODE = /^[A-Za-z0-9_-]{22}$/;

export const verifyCertificateInput = z.strictObject({
  clinicId: z.uuid(),
  code: z.string().regex(CERTIFICATE_CODE),
});

/** The letterhead, doctor and patient as they stood at issue. */
export type CertificateSheet = Omit<PrescriptionSheet, 'weight'>;

export interface Certificate {
  id: string;
  /** The day it was issued, in India. */
  date: string;
  issuedAt: string;
  code: string;
  content: CertificateContent;
  sheet: CertificateSheet;
  cancelled: { at: string; by: string | null; reason: string } | null;
}

export interface Certificates {
  today: string;
  /** Latest first. */
  certificates: Certificate[];
}

/**
 * What anyone holding the paper is told: enough to compare with it, and nothing about the illness
 * or why the patient was referred.
 */
export interface CertificateCheck {
  clinicName: string;
  kind: CertificateKind;
  date: string;
  doctor: string;
  registrationNumber: string;
  patientName: string;
  restFrom?: string;
  restTo?: string;
  fitFrom?: string;
  purpose?: string;
  cancelledOn: string | null;
  /** The copy answering may lack a recent cancellation: when it last heard from the clinic. */
  behind: boolean;
  asOf: string | null;
}
