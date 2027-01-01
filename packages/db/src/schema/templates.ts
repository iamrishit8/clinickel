/** A doctor's named prescriptions, put on another with one tap. */
import type { PrescriptionLine } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';

/**
 * Taken off the list, never deleted. Names are not unique in the database: two servers apart can
 * each be given one, and both are then kept.
 */
export const prescriptionTemplates = pgTable(
  'prescription_templates',
  {
    ...tenantColumns(),
    membershipId: uuid('membership_id').notNull(),
    name: text('name').notNull(),
    items: jsonb('items').$type<PrescriptionLine[]>().notNull(),
    advice: text('advice').notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (table) => [check('prescription_templates_items', sql`jsonb_typeof(${table.items}) = 'array'`)],
);
