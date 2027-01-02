import { and, asc, desc, eq, gt, gte, inArray, lt } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { expensePayments, expenses, expenseStrikes, vendors } from './schema/index.ts';

export type VendorRow = typeof vendors.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;
export type ExpensePaymentRow = typeof expensePayments.$inferSelect;
export type ExpenseStrikeRow = typeof expenseStrikes.$inferSelect;

export const listVendors = (tx: TenantTx) =>
  tx.select().from(vendors).orderBy(asc(vendors.name), asc(vendors.id));

export async function addVendor(tx: TenantTx, row: typeof vendors.$inferInsert) {
  const [added] = await tx.insert(vendors).values(row).returning({ id: vendors.id });
  if (!added) throw new Error('The vendor was not saved');
  return added.id;
}

export const updateVendor = (
  tx: TenantTx,
  id: string,
  changes: Pick<VendorRow, 'name' | 'phone' | 'gstin' | 'active'>,
) =>
  tx
    .update(vendors)
    .set({ ...changes, updatedAt: new Date() })
    .where(eq(vendors.id, id));

export async function addExpense(tx: TenantTx, row: typeof expenses.$inferInsert) {
  const [added] = await tx.insert(expenses).values(row).returning({ id: expenses.id });
  if (!added) throw new Error('The expense was not saved');
  return added.id;
}

export async function addExpensePayment(tx: TenantTx, row: typeof expensePayments.$inferInsert) {
  const [added] = await tx.insert(expensePayments).values(row).returning({
    id: expensePayments.id,
  });
  if (!added) throw new Error('The payment was not saved');
  return added.id;
}

export const addExpenseStrike = (tx: TenantTx, row: typeof expenseStrikes.$inferInsert) =>
  tx.insert(expenseStrikes).values(row);

/** Every expense, oldest bill first. What is owed is added up on each read. */
export const listExpenses = (tx: TenantTx) =>
  tx.select().from(expenses).orderBy(asc(expenses.billDate), asc(expenses.recordedAt));

export const listExpensePayments = (tx: TenantTx) =>
  tx.select().from(expensePayments).orderBy(asc(expensePayments.paidAt), asc(expensePayments.id));

export const listExpenseStrikes = (tx: TenantTx) =>
  tx.select().from(expenseStrikes).orderBy(asc(expenseStrikes.struckAt), asc(expenseStrikes.id));

export const expenseById = async (tx: TenantTx, id: string) =>
  (await tx.select().from(expenses).where(eq(expenses.id, id)))[0];

export const expensePaymentById = async (tx: TenantTx, id: string) =>
  (await tx.select().from(expensePayments).where(eq(expensePayments.id, id)))[0];

export const paymentsOfExpense = (tx: TenantTx, expenseId: string) =>
  tx.select().from(expensePayments).where(eq(expensePayments.expenseId, expenseId));

export const strikesOf = (tx: TenantTx, paymentIds: string[]) =>
  paymentIds.length === 0
    ? Promise.resolve([])
    : tx.select().from(expenseStrikes).where(inArray(expenseStrikes.paymentId, paymentIds));

export const strikeOfExpense = async (tx: TenantTx, expenseId: string) =>
  (await tx.select().from(expenseStrikes).where(eq(expenseStrikes.expenseId, expenseId)))[0];

async function standing(tx: TenantTx, rows: ExpensePaymentRow[]) {
  const struck = new Set(
    (
      await strikesOf(
        tx,
        rows.map((row) => row.id),
      )
    ).map((one) => one.paymentId),
  );
  return rows.filter((row) => !struck.has(row.id));
}

/** One day's payments out that stand, latest first, with what each was for. */
export async function expensePaymentsOn(tx: TenantTx, date: string) {
  const found = await tx
    .select({ payment: expensePayments, description: expenses.description })
    .from(expensePayments)
    .innerJoin(expenses, eq(expenses.id, expensePayments.expenseId))
    .where(eq(expensePayments.date, date))
    .orderBy(desc(expensePayments.paidAt), desc(expensePayments.id));
  const live = new Set(
    (
      await standing(
        tx,
        found.map((one) => one.payment),
      )
    ).map((row) => row.id),
  );
  return found
    .filter((one) => live.has(one.payment.id))
    .map((one) => ({ ...one.payment, description: one.description }));
}

/** The branch's payments out that stand, on days before `before`, as `moneyMoved` counts them. */
export async function expensePaymentsMoved(
  tx: TenantTx,
  branchId: string,
  from: { date: string } | { after: Date },
  before: string,
) {
  const rows = await tx
    .select()
    .from(expensePayments)
    .where(
      and(
        eq(expensePayments.branchId, branchId),
        'date' in from
          ? gte(expensePayments.date, from.date)
          : gt(expensePayments.paidAt, from.after),
        lt(expensePayments.date, before),
      ),
    );
  return standing(tx, rows);
}
