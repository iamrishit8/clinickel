/** Certificates and referral letters. Rows are only ever added: a wrong one is cancelled. */
import type { CertificateContent, CertificateSheet } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';

export const certificates = pgTable(
  'certificates',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    /** Random, printed in the QR code. */
    code: text('code').notNull(),
    content: jsonb('content').$type<CertificateContent>().notNull(),
    sheet: jsonb('sheet').$type<CertificateSheet>().notNull(),
  },
  (table) => [
    unique('certificates_clinic_id_id').on(table.clinicId, table.id),
    unique('certificates_code').on(table.clinicId, table.code),
    index('certificates_patient').on(table.clinicId, table.patientId, table.issuedAt),
    foreignKey({
      name: 'certificates_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check('certificates_content', sql`jsonb_typeof(${table.content}) = 'object'`),
  ],
);

/** A certificate that no longer holds. Two servers may each add one; any one is enough. */
export const certificateCancellations = pgTable(
  'certificate_cancellations',
  {
    ...tenantColumns(),
    certificateId: uuid('certificate_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }).notNull(),
    reason: text('reason').notNull(),
  },
  (table) => [
    index('certificate_cancellations_of').on(table.clinicId, table.certificateId),
    foreignKey({
      name: 'certificate_cancellations_certificate',
      columns: [table.clinicId, table.certificateId],
      foreignColumns: [certificates.clinicId, certificates.id],
    }),
  ],
);
