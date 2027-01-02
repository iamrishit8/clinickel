import { and, asc, desc, eq, inArray, max, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import {
  advanceUses,
  bills,
  paymentChecks,
  payments,
  services,
  taxRegistrations,
  upiAccounts,
} from './schema/index.ts';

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

export type PaymentRow = typeof payments.$inferSelect;

export const listUpiAccounts = (tx: TenantTx) => tx.select().from(upiAccounts);

export async function setUpiAccount(
  tx: TenantTx,
  row: { clinicId: string; branchId: string; upiId: string | null },
) {
  await tx
    .insert(upiAccounts)
    .values(row)
    .onConflictDoUpdate({
      target: [upiAccounts.clinicId, upiAccounts.branchId],
      set: { upiId: row.upiId, updatedAt: new Date() },
    });
}

export async function billById(tx: TenantTx, billId: string) {
  const [found] = await tx.select().from(bills).where(eq(bills.id, billId));
  return found;
}

export const addPayments = (tx: TenantTx, rows: (typeof payments.$inferInsert)[]) =>
  tx.insert(payments).values(rows).returning({ id: payments.id });

export const addAdvanceUse = (tx: TenantTx, row: typeof advanceUses.$inferInsert) =>
  tx.insert(advanceUses).values(row);

export const addPaymentCheck = (tx: TenantTx, row: typeof paymentChecks.$inferInsert) =>
  tx.insert(paymentChecks).values(row);

export const paymentsForBills = (tx: TenantTx, billIds: string[]) =>
  tx.select().from(payments).where(inArray(payments.billId, billIds)).orderBy(asc(payments.id));

export const paymentsOn = (tx: TenantTx, date: string) =>
  tx.select().from(payments).where(eq(payments.date, date)).orderBy(asc(payments.id));

export const paymentsFrom = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(payments)
    .where(inArray(payments.patientId, patientIds))
    .orderBy(desc(payments.receivedAt), desc(payments.id));

export async function paymentById(tx: TenantTx, paymentId: string) {
  const [found] = await tx.select().from(payments).where(eq(payments.id, paymentId));
  return found;
}

/** Recorded as not yet seen, and nobody has looked since. Oldest first. */
export const uncheckedPayments = (tx: TenantTx) =>
  tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.toVerify, true),
        sql`not exists (select 1 from ${paymentChecks} where ${paymentChecks.paymentId} = ${payments.id})`,
      ),
    )
    .orderBy(asc(payments.receivedAt), asc(payments.id));

/** Whether a UPI request's money is already recorded. */
export async function upiRequestUsed(tx: TenantTx, upiRequest: string) {
  const found = await tx
    .select({ id: payments.id })
    .from(payments)
    .where(eq(payments.upiRequest, upiRequest))
    .limit(1);
  return found.length > 0;
}

/** The checks on these payments, oldest first. */
export const checksOn = (tx: TenantTx, paymentIds: string[]) =>
  tx
    .select()
    .from(paymentChecks)
    .where(inArray(paymentChecks.paymentId, paymentIds))
    .orderBy(asc(paymentChecks.checkedAt), asc(paymentChecks.id));

export const advanceUsesForBills = (tx: TenantTx, billIds: string[]) =>
  tx.select().from(advanceUses).where(inArray(advanceUses.billId, billIds));

export const advanceUsesFrom = (tx: TenantTx, patientIds: string[]) =>
  tx.select().from(advanceUses).where(inArray(advanceUses.patientId, patientIds));
