/** Reads and writes of appointments. All run inside a tenant transaction. */
import { and, asc, eq, gte, inArray, ne, type SQL } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { appointments } from './schema/index.ts';

export type AppointmentRow = typeof appointments.$inferSelect;

const select = (tx: TenantTx, ...where: (SQL | undefined)[]) =>
  tx
    .select()
    .from(appointments)
    .where(and(...where))
    .orderBy(asc(appointments.date), asc(appointments.time), asc(appointments.id));

export async function findAppointment(tx: TenantTx, id: string) {
  const [row] = await select(tx, eq(appointments.id, id));
  return row;
}

/** Everything booked at one branch on one date, cancelled ones too. */
export const appointmentsOn = (tx: TenantTx, branchId: string, date: string) =>
  select(tx, eq(appointments.branchId, branchId), eq(appointments.date, date));

/** Those still booked from `date` on. */
export const bookedFrom = (tx: TenantTx, date: string) =>
  select(tx, gte(appointments.date, date), eq(appointments.status, 'booked'));

/** From `date` on and not cancelled, for any of these records. */
export const appointmentsOfPatients = (tx: TenantTx, patientIds: string[], date: string) =>
  select(
    tx,
    inArray(appointments.patientId, patientIds),
    gte(appointments.date, date),
    ne(appointments.status, 'cancelled'),
  );

export async function insertAppointment(
  tx: TenantTx,
  values: typeof appointments.$inferInsert,
): Promise<void> {
  await tx.insert(appointments).values(values);
}

export async function updateAppointment(
  tx: TenantTx,
  id: string,
  values: Partial<typeof appointments.$inferInsert>,
): Promise<void> {
  await tx
    .update(appointments)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(appointments.id, id));
}
