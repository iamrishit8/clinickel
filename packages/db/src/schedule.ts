/** Reads and writes of doctors' schedules and holidays. All run inside a tenant transaction. */
import { and, asc, eq, gte } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { doctorSchedules, holidays } from './schema/index.ts';

export async function listDoctorSchedules(tx: TenantTx) {
  const { membershipId, branchId, sessions } = doctorSchedules;
  return tx.select({ staffId: membershipId, branchId, sessions }).from(doctorSchedules);
}

export async function saveDoctorSchedule(
  tx: TenantTx,
  values: typeof doctorSchedules.$inferInsert,
): Promise<void> {
  await tx
    .insert(doctorSchedules)
    .values(values)
    .onConflictDoUpdate({
      target: [doctorSchedules.clinicId, doctorSchedules.membershipId, doctorSchedules.branchId],
      set: { sessions: values.sessions, updatedAt: new Date() },
    });
}

const holidayColumns = {
  id: holidays.id,
  branchId: holidays.branchId,
  staffId: holidays.membershipId,
  from: holidays.fromDate,
  to: holidays.toDate,
  reason: holidays.reason,
};

/** Those not cancelled that end on or after `date`, soonest first. */
export async function listHolidays(tx: TenantTx, date: string) {
  return tx
    .select(holidayColumns)
    .from(holidays)
    .where(and(eq(holidays.active, true), gte(holidays.toDate, date)))
    .orderBy(asc(holidays.fromDate), asc(holidays.id));
}

export async function insertHoliday(
  tx: TenantTx,
  values: typeof holidays.$inferInsert,
): Promise<string> {
  const [row] = await tx.insert(holidays).values(values).returning({ id: holidays.id });
  if (!row) throw new Error('The holiday was not saved');
  return row.id;
}

/** The holiday as it was, if there was one to cancel. */
export async function cancelHolidayRow(tx: TenantTx, id: string) {
  const [found] = await tx
    .update(holidays)
    .set({ active: false, updatedAt: new Date() })
    .where(and(eq(holidays.id, id), eq(holidays.active, true)))
    .returning(holidayColumns);
  return found;
}
