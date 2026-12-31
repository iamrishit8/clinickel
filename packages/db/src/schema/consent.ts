import {
  CONSENT_DECISIONS,
  CONSENT_METHODS,
  CONSENT_PURPOSES,
  GUARDIAN_RELATIONS,
} from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';
import { oneOf } from './sql.ts';

/** A ledger: each agreement and withdrawal is added, and none is ever changed or removed. */
export const consentEvents = pgTable(
  'consent_events',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    purpose: text('purpose', { enum: CONSENT_PURPOSES }).notNull(),
    decision: text('decision', { enum: CONSENT_DECISIONS }).notNull(),
    language: text('language').notNull(),
    noticeLanguage: text('notice_language'),
    noticeVersion: integer('notice_version'),
    method: text('method', { enum: CONSENT_METHODS }).notNull(),
    guardianName: text('guardian_name'),
    guardianRelation: text('guardian_relation', { enum: GUARDIAN_RELATIONS }),
    recordedBy: uuid('recorded_by'),
    /** For an agreement: the IDs of the withdrawals it was made knowing of. */
    answers: jsonb('answers').$type<string[]>(),
  },
  (table) => [
    foreignKey({
      name: 'consent_events_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    index('consent_events_clinic_id_patient').on(table.clinicId, table.patientId),
    check('consent_events_purpose', sql`${table.purpose} in (${oneOf(CONSENT_PURPOSES)})`),
    check('consent_events_decision', sql`${table.decision} in (${oneOf(CONSENT_DECISIONS)})`),
    check('consent_events_method', sql`${table.method} in (${oneOf(CONSENT_METHODS)})`),
    check(
      'consent_events_guardian_relation',
      sql`${table.guardianRelation} in (${oneOf(GUARDIAN_RELATIONS)})`,
    ),
    check(
      'consent_events_guardian_whole',
      sql`(${table.guardianName} is null) = (${table.guardianRelation} is null)`,
    ),
    check(
      'consent_events_notice_when_given',
      sql`(${table.decision} = 'given') = (${table.noticeVersion} is not null and ${table.noticeLanguage} is not null)`,
    ),
  ],
);
