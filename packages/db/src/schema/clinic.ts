import { boolean, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns.ts';

export const clinics = pgTable('clinics', {
  id: id(),
  name: text('name').notNull(),
  ...timestamps(),
});

/** Every other clinic-owned table starts with these. */
export const tenantColumns = () => ({
  id: id(),
  clinicId: uuid('clinic_id')
    .notNull()
    .references(() => clinics.id),
  ...timestamps(),
});

export const branches = pgTable(
  'branches',
  {
    ...tenantColumns(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    pinCode: text('pin_code').notNull(),
    phone: text('phone').notNull(),
    /** A closed branch is kept: records point to it. */
    active: boolean('active').notNull().default(true),
  },
  (table) => [unique('branches_clinic_id_id').on(table.clinicId, table.id)],
);
