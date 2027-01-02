import type { Permission } from '../permissions.ts';

const doctors = (action: string): Permission => ({ action, roles: ['doctor'] });

/** Certificates and referral letters are clinical records: a doctor's alone. */
export const CERTIFICATE_PERMISSIONS = {
  readCertificates: doctors('certificate.read'),
  issueCertificates: doctors('certificate.issue'),
  cancelCertificates: doctors('certificate.cancel'),
  /** Whoever holds the paper, through the public page, with nobody signed in. */
  verifyCertificates: { action: 'certificate.verify', roles: [], system: true },
} satisfies Record<string, Permission>;
