import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  foreignKey,
  index,
  pgTable,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';

/**
 * A ledger: a reading entered wrongly is struck out by a row that names it and holds nothing,
 * never changed.
 */
export const vitalReadings = pgTable(
  'vital_readings',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    takenAt: timestamp('taken_at', { withTimezone: true }).notNull(),
    weightKg: doublePrecision('weight_kg'),
    heightCm: doublePrecision('height_cm'),
    headCm: doublePrecision('head_cm'),
    temperatureF: doublePrecision('temperature_f'),
    pulse: doublePrecision('pulse'),
    systolic: doublePrecision('systolic'),
    diastolic: doublePrecision('diastolic'),
    spo2: doublePrecision('spo2'),
    respiratory: doublePrecision('respiratory'),
    strikesId: uuid('strikes_id'),
    recordedBy: uuid('recorded_by').notNull(),
  },
  (table) => [
    unique('vital_readings_clinic_id_id').on(table.clinicId, table.id),
    foreignKey({
      name: 'vital_readings_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'vital_readings_strikes',
      columns: [table.clinicId, table.strikesId],
      foreignColumns: [table.clinicId, table.id],
    }),
    index('vital_readings_patient_id').on(table.clinicId, table.patientId),
    check(
      'vital_readings_content',
      sql`(${table.strikesId} is null) = (num_nonnulls(${table.weightKg}, ${table.heightCm}, ${table.headCm}, ${table.temperatureF}, ${table.pulse}, ${table.systolic}, ${table.diastolic}, ${table.spo2}, ${table.respiratory}) > 0)`,
    ),
  ],
);
