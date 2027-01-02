import { and, asc, desc, eq, inArray, max } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { bills, services, taxRegistrations } from './schema/index.ts';

export type ServiceRow = typeof services.$inferSelect;
export type BillRow = typeof bills.$inferSelect;

export const listServices = (tx: TenantTx) =>
  tx.select().from(services).orderBy(asc(services.name), asc(services.id));

export async function addService(tx: TenantTx, row: typeof services.$inferInsert) {
  const [added] = await tx.insert(services).values(row).returning({ id: services.id });
  if (!added) throw new Error('The item was not saved');
  return added.id;
}

export async function changeService(
  tx: TenantTx,
  serviceId: string,
  changes: Partial<typeof services.$inferInsert>,
) {
  await tx
    .update(services)
    .set({ ...changes, updatedAt: new Date() })
    .where(eq(services.id, serviceId));
}

export const listTaxRegistrations = (tx: TenantTx) => tx.select().from(taxRegistrations);

export async function setTaxRegistration(
  tx: TenantTx,
  row: { clinicId: string; branchId: string; gstin: string | null },
) {
  await tx
    .insert(taxRegistrations)
    .values(row)
    .onConflictDoUpdate({
      target: [taxRegistrations.clinicId, taxRegistrations.branchId],
      set: { gstin: row.gstin, updatedAt: new Date() },
    });
}

/** The highest number used in the series that year; 0 if none. Hold the clinic while numbering. */
export async function lastBillSequence(tx: TenantTx, series: string, financialYear: string) {
  const [found] = await tx
    .select({ last: max(bills.sequence) })
    .from(bills)
    .where(and(eq(bills.series, series), eq(bills.financialYear, financialYear)));
  return found?.last ?? 0;
}

export async function addBill(tx: TenantTx, row: typeof bills.$inferInsert) {
  const [added] = await tx.insert(bills).values(row).returning({ id: bills.id });
  if (!added) throw new Error('The bill was not saved');
  return added.id;
}

/** Latest first. */
export const billsOn = (tx: TenantTx, date: string) =>
  tx.select().from(bills).where(eq(bills.date, date)).orderBy(desc(bills.issuedAt), desc(bills.id));

/** Every bill of the person (`patientGroup`), latest first. */
export const billsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(bills)
    .where(inArray(bills.patientId, patientIds))
    .orderBy(desc(bills.issuedAt), desc(bills.id));
