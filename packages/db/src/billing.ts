import { and, asc, between, desc, eq, gt, gte, inArray, lt, max, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import {
  advanceUses,
  bills,
  cashCounts,
  cashOpenings,
  creditNotes,
  discountDecisions,
  discountLimits,
  discountRequests,
  refunds,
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

export type CreditNoteRow = typeof creditNotes.$inferSelect;
export type RefundRow = typeof refunds.$inferSelect;

/** As `lastBillSequence`, for the credit notes' own series. */
export async function lastCreditNoteSequence(tx: TenantTx, series: string, financialYear: string) {
  const [found] = await tx
    .select({ last: max(creditNotes.sequence) })
    .from(creditNotes)
    .where(and(eq(creditNotes.series, series), eq(creditNotes.financialYear, financialYear)));
  return found?.last ?? 0;
}

export const addCreditNote = (tx: TenantTx, row: typeof creditNotes.$inferInsert) =>
  tx.insert(creditNotes).values(row).returning({ id: creditNotes.id });

/** Earliest first: where two servers each cancelled a bill, the first note is the one that counts. */
export const creditNotesForBills = (tx: TenantTx, billIds: string[]) =>
  tx
    .select()
    .from(creditNotes)
    .where(inArray(creditNotes.billId, billIds))
    .orderBy(asc(creditNotes.issuedAt), asc(creditNotes.id));

export const addRefund = (tx: TenantTx, row: typeof refunds.$inferInsert) =>
  tx.insert(refunds).values(row).returning({ id: refunds.id });

export const refundsOn = (tx: TenantTx, date: string) =>
  tx.select().from(refunds).where(eq(refunds.date, date)).orderBy(desc(refunds.refundedAt));

export const refundsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(refunds)
    .where(inArray(refunds.patientId, patientIds))
    .orderBy(desc(refunds.refundedAt), desc(refunds.id));

/**
 * The bills with money still to pay, oldest first, with how much. It counts as `billStanding` does:
 * a cancelled bill owes nothing, and money struck off or not arrived does not count.
 */
export async function billsWithDues(tx: TenantTx) {
  const found = (await tx.execute(sql`
    with paid as (
      select p.bill_id, sum(p.amount_paise) as paise
      from ${payments} p
      where p.bill_id is not null and coalesce(
        (select c.received from ${paymentChecks} c where c.payment_id = p.id
          order by c.checked_at desc, c.id desc limit 1),
        true)
      group by p.bill_id
    ), used as (
      select bill_id, sum(amount_paise) as paise from ${advanceUses} group by bill_id
    )
    select b.id, b.total_paise - coalesce(paid.paise, 0) - coalesce(used.paise, 0) as due
    from ${bills} b
    left join paid on paid.bill_id = b.id
    left join used on used.bill_id = b.id
    where not exists (select 1 from ${creditNotes} n where n.bill_id = b.id)
      and b.total_paise > coalesce(paid.paise, 0) + coalesce(used.paise, 0)
    order by b.issued_at, b.id
  `)) as unknown as { rows: { id: string; due: string }[] };
  return found.rows.map((row) => ({ id: row.id, duePaise: Number(row.due) }));
}

export const billsByIds = (tx: TenantTx, billIds: string[]) =>
  tx
    .select()
    .from(bills)
    .where(inArray(bills.id, billIds))
    .orderBy(asc(bills.issuedAt), asc(bills.id));

export type DiscountRequestRow = typeof discountRequests.$inferSelect;

export const listDiscountLimits = (tx: TenantTx) => tx.select().from(discountLimits);

export async function setDiscountLimitRow(tx: TenantTx, row: typeof discountLimits.$inferInsert) {
  await tx
    .insert(discountLimits)
    .values(row)
    .onConflictDoUpdate({
      target: [discountLimits.clinicId, discountLimits.role],
      set: { maxPercent: row.maxPercent, updatedAt: new Date() },
    });
}

export async function addDiscountRequest(tx: TenantTx, row: typeof discountRequests.$inferInsert) {
  const [added] = await tx
    .insert(discountRequests)
    .values(row)
    .returning({ id: discountRequests.id });
  if (!added) throw new Error('The request was not saved');
  return added.id;
}

export async function discountRequestById(tx: TenantTx, id: string) {
  const [found] = await tx.select().from(discountRequests).where(eq(discountRequests.id, id));
  return found;
}

/** Newest first. */
export const discountRequestsOn = (tx: TenantTx, date: string) =>
  tx
    .select()
    .from(discountRequests)
    .where(eq(discountRequests.date, date))
    .orderBy(desc(discountRequests.askedAt), desc(discountRequests.id));

export async function addDiscountDecision(
  tx: TenantTx,
  row: typeof discountDecisions.$inferInsert,
) {
  await tx.insert(discountDecisions).values(row);
}

export const discountDecisionsFor = async (tx: TenantTx, requestIds: string[]) =>
  requestIds.length === 0
    ? []
    : tx
        .select()
        .from(discountDecisions)
        .where(inArray(discountDecisions.requestId, requestIds))
        .orderBy(asc(discountDecisions.decidedAt), asc(discountDecisions.id));

/** The bills issued on these approvals. */
export const billsOfDiscountRequests = async (tx: TenantTx, requestIds: string[]) =>
  requestIds.length === 0
    ? []
    : tx
        .select({ requestId: bills.discountRequestId, number: bills.number })
        .from(bills)
        .where(inArray(bills.discountRequestId, requestIds));

export type CashOpeningRow = typeof cashOpenings.$inferSelect;
export type CashCountRow = typeof cashCounts.$inferSelect;

export const addCashOpening = (tx: TenantTx, row: typeof cashOpenings.$inferInsert) =>
  tx.insert(cashOpenings).values(row);

export const addCashCount = (tx: TenantTx, row: typeof cashCounts.$inferInsert) =>
  tx.insert(cashCounts).values(row);

/** Latest first, so the first one found for a branch is the one that stands. */
export const cashOpeningsOn = (tx: TenantTx, date: string) =>
  tx
    .select()
    .from(cashOpenings)
    .where(eq(cashOpenings.date, date))
    .orderBy(desc(cashOpenings.recordedAt), desc(cashOpenings.id));

/** Latest first, as above. */
export const cashCountsOn = (tx: TenantTx, date: string) =>
  tx
    .select()
    .from(cashCounts)
    .where(eq(cashCounts.date, date))
    .orderBy(desc(cashCounts.countedAt), desc(cashCounts.id));

/** The standing count of each day before this one, latest day first. */
export const standingCashCounts = (tx: TenantTx, branchId: string, before: string, limit: number) =>
  tx
    .selectDistinctOn([cashCounts.date])
    .from(cashCounts)
    .where(and(eq(cashCounts.branchId, branchId), lt(cashCounts.date, before)))
    .orderBy(desc(cashCounts.date), desc(cashCounts.countedAt), desc(cashCounts.id))
    .limit(limit);

/** The latest opening of the latest day before this one. */
export async function lastCashOpening(tx: TenantTx, branchId: string, before: string) {
  const [found] = await tx
    .select()
    .from(cashOpenings)
    .where(and(eq(cashOpenings.branchId, branchId), lt(cashOpenings.date, before)))
    .orderBy(desc(cashOpenings.date), desc(cashOpenings.recordedAt), desc(cashOpenings.id))
    .limit(1);
  return found;
}

/**
 * The branch's money on days before `before`: either all of it from a day on, or what was recorded
 * after a moment.
 */
export async function moneyMoved(
  tx: TenantTx,
  branchId: string,
  from: { date: string } | { after: Date },
  before: string,
) {
  const paid = await tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.branchId, branchId),
        'date' in from ? gte(payments.date, from.date) : gt(payments.receivedAt, from.after),
        lt(payments.date, before),
      ),
    );
  const returned = await tx
    .select()
    .from(refunds)
    .where(
      and(
        eq(refunds.branchId, branchId),
        'date' in from ? gte(refunds.date, from.date) : gt(refunds.refundedAt, from.after),
        lt(refunds.date, before),
      ),
    );
  return { payments: paid, refunds: returned };
}

/** Bills dated within the days, both included, oldest first. */
export const billsBetween = (tx: TenantTx, from: string, to: string) =>
  tx
    .select()
    .from(bills)
    .where(between(bills.date, from, to))
    .orderBy(asc(bills.date), asc(bills.issuedAt), asc(bills.id));

export const creditNotesBetween = (tx: TenantTx, from: string, to: string) =>
  tx
    .select()
    .from(creditNotes)
    .where(between(creditNotes.date, from, to))
    .orderBy(asc(creditNotes.issuedAt), asc(creditNotes.id));

export const paymentsBetween = (tx: TenantTx, from: string, to: string) =>
  tx
    .select()
    .from(payments)
    .where(between(payments.date, from, to))
    .orderBy(asc(payments.receivedAt), asc(payments.id));

export const refundsBetween = (tx: TenantTx, from: string, to: string) =>
  tx
    .select()
    .from(refunds)
    .where(between(refunds.date, from, to))
    .orderBy(asc(refunds.refundedAt), asc(refunds.id));
