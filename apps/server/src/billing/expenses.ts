/**
 * Expenses, vendors and what is paid to them. Nothing is stored as a balance: what is owed is added
 * up from the entries, which are only ever added.
 */
import {
  expensesInput,
  payExpenseInput,
  recordExpenseInput,
  saveVendorInput,
  strikeExpenseInput,
  type Expense,
  type ExpenseBook,
  type PayExpenseInput,
  type Struck,
} from '@clinickel/contracts';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  expenseStanding,
  isAllowed,
  isGstin,
  isPettyCash,
  looksLikeCardNumber,
  todayInIndia,
} from '@clinickel/core';
import {
  addExpense,
  addExpensePayment,
  addExpenseStrike,
  addVendor,
  expenseById,
  expensePaymentById,
  findMembership,
  listBranches,
  listExpensePayments,
  listExpenses,
  listExpenseStrikes,
  listMemberships,
  listVendors,
  paymentsOfExpense,
  strikeOfExpense,
  strikesOf,
  updateVendor,
  type ExpenseStrikeRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand, defineQuery, staffOf } from '../pipeline/command.ts';
import { drawerHolds } from './cash.ts';
import { branchOfStaff } from './commands.ts';

export const readExpenses = defineQuery({
  permission: may.readExpenses,
  input: expensesInput,
  async run({ tx, actor, input }) {
    const today = todayInIndia(new Date());
    const month = input.month ?? today.slice(0, 7);
    const member = await findMembership(tx, staffOf(actor).staffId);
    const works = (branchId: string) =>
      !member || member.branches === 'all' || member.branches.includes(branchId);
    const branches = (await listBranches(tx)).filter((one) => one.active && works(one.id));
    const names = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const vendors = await listVendors(tx);
    const vendorNames = new Map(vendors.map((one) => [one.id, one.name]));

    const strikes = await listExpenseStrikes(tx);
    // The first strike-off stands, where two servers each made one.
    const struck = (match: (row: ExpenseStrikeRow) => boolean): Struck | null => {
      const row = strikes.find(match);
      return row
        ? {
            reason: row.reason,
            by: names.get(row.membershipId) ?? null,
            at: row.struckAt.toISOString(),
          }
        : null;
    };
    const payments = await listExpensePayments(tx);

    const all: Expense[] = (await listExpenses(tx))
      .filter((row) => works(row.branchId))
      .map((row) => {
        const own = payments
          .filter((one) => one.expenseId === row.id)
          .map((one) => ({
            id: one.id,
            method: one.method,
            amountPaise: one.amountPaise,
            reference: one.reference,
            date: one.date,
            paidBy: names.get(one.membershipId) ?? null,
            struck: struck((strike) => strike.paymentId === one.id),
          }));
        const gone = struck((strike) => strike.expenseId === row.id);
        return {
          id: row.id,
          branchId: row.branchId,
          vendorId: row.vendorId,
          vendorName: row.vendorId ? (vendorNames.get(row.vendorId) ?? null) : null,
          vendorGstin: row.vendorGstin,
          category: row.category,
          description: row.description,
          billNumber: row.billNumber,
          billDate: row.billDate,
          amountPaise: row.amountPaise,
          gstPaise: row.gstPaise,
          ...expenseStanding(row.amountPaise, own, gone !== null),
          recordedBy: names.get(row.membershipId) ?? null,
          recordedAt: row.recordedAt.toISOString(),
          struck: gone,
          payments: own,
        };
      });

    const inMonth = all.filter((one) => one.billDate.startsWith(month)).reverse();
    const owed = all.filter((one) => one.duePaise > 0);
    const sum = (amounts: number[]) => amounts.reduce((total, one) => total + one, 0);
    const result: ExpenseBook = {
      today,
      month,
      expenses: inMonth,
      owed,
      vendors: vendors.map(({ id, name, phone, gstin, active }) => ({
        id,
        name,
        phone,
        gstin,
        active,
        duePaise: sum(owed.filter((one) => one.vendorId === id).map((one) => one.duePaise)),
      })),
      branches: branches.map(({ id, name }) => ({ id, name })),
      totalPaise: sum(inMonth.filter((one) => !one.struck).map((one) => one.amountPaise)),
      totalDuePaise: sum(inMonth.map((one) => one.duePaise)),
    };
    // No patient is named, so nobody's record is looked at.
    return { result, viewed: [] };
  },
});

export const saveVendor = defineCommand({
  permission: may.saveVendors,
  input: saveVendorInput,
  async run({ tx, actor, input: { vendorId, ...details } }) {
    await holdPatients(tx);
    if (details.gstin && !isGstin(details.gstin)) {
      throw new AppError('validation_failed', 'That GSTIN is not valid. Check each character.');
    }
    const all = await listVendors(tx);
    const before = all.find((one) => one.id === vendorId);
    if (vendorId && !before) throw new AppError('not_found', 'That vendor was not found.');
    const same = details.name.toLocaleLowerCase('en-IN');
    if (all.some((one) => one.id !== vendorId && one.name.toLocaleLowerCase('en-IN') === same)) {
      throw new AppError('conflict', 'A vendor with that name is already on the list.');
    }
    let id = vendorId;
    if (id) await updateVendor(tx, id, details);
    else id = await addVendor(tx, { clinicId: actor.clinicId, ...details });
    return {
      result: { vendorId: id },
      audit: [
        {
          entityType: 'vendor',
          entityId: id,
          ...(before && {
            before: {
              name: before.name,
              phone: before.phone,
              gstin: before.gstin,
              active: before.active,
            },
          }),
          after: details,
        },
      ],
    };
  },
});

interface Paying {
  clinicId: string;
  branchId: string;
  staffId: string;
  expenseId: string;
  today: string;
}

/** Records one payment out, after testing it. The clinic is already held. */
async function pay(
  tx: TenantTx,
  { clinicId, branchId, staffId, expenseId, today }: Paying,
  {
    method,
    amountPaise,
    reference,
    paidOn,
  }: Pick<PayExpenseInput, 'method' | 'amountPaise' | 'reference' | 'paidOn'>,
) {
  const date = paidOn ?? today;
  if (reference && looksLikeCardNumber(reference)) {
    throw new AppError('validation_failed', 'Never enter a card number. Use the slip number.');
  }
  if (date > today) throw new AppError('validation_failed', 'That date has not come yet.');
  if (method === 'cash') {
    // The drawer can be counted on its own day alone, so cash cannot be dated back.
    if (date !== today) {
      throw new AppError('validation_failed', 'Cash paid out is recorded on the day it is paid.');
    }
    const holds = await drawerHolds(tx, branchId, today);
    if (holds !== null && amountPaise > holds) {
      throw new AppError(
        'conflict',
        'The drawer does not hold that much. If cash was added, record the opening cash first.',
      );
    }
  }
  await addExpensePayment(tx, {
    clinicId,
    expenseId,
    branchId,
    membershipId: staffId,
    method,
    amountPaise,
    reference: reference ?? null,
    date,
    paidAt: new Date(),
  });
}

export const recordExpense = defineCommand({
  permission: may.recordExpenses,
  input: recordExpenseInput,
  async run({ tx, actor, input }) {
    const { staffId } = staffOf(actor);
    const { branchId, vendorId, amountPaise, gstPaise, payment, billNumber } = input;
    await holdPatients(tx);
    await branchOfStaff(tx, staffId, branchId);
    const today = todayInIndia(new Date());
    const billDate = input.billDate ?? today;
    if (!isAllowed(actor, may.payVendors) && !isPettyCash({ ...input, billDate, today })) {
      throw new AppError(
        'forbidden',
        'Only small expenses paid in full from the drawer can be recorded here.',
      );
    }
    if (billDate > today) throw new AppError('validation_failed', 'That date has not come yet.');
    if (gstPaise > amountPaise) {
      throw new AppError('validation_failed', 'The GST is more than the whole amount.');
    }
    if (payment && payment.amountPaise > amountPaise) {
      throw new AppError('validation_failed', 'More than the amount cannot be paid.');
    }
    const vendor = vendorId
      ? (await listVendors(tx)).find((one) => one.id === vendorId)
      : undefined;
    if (vendorId && !vendor?.active) {
      throw new AppError('not_found', 'That vendor was not found.');
    }
    if (!vendor && payment?.amountPaise !== amountPaise) {
      throw new AppError(
        'validation_failed',
        'Choose the vendor, or pay in full: money cannot be owed to nobody.',
      );
    }
    if (vendor && billNumber) {
      const same = billNumber.toLocaleLowerCase('en-IN');
      const struck = new Set((await listExpenseStrikes(tx)).map((one) => one.expenseId));
      const entered = (await listExpenses(tx)).some(
        (one) =>
          one.vendorId === vendor.id &&
          one.billNumber?.toLocaleLowerCase('en-IN') === same &&
          !struck.has(one.id),
      );
      if (entered) {
        throw new AppError('conflict', 'This vendor’s bill with that number is already recorded.');
      }
    }
    const expenseId = await addExpense(tx, {
      clinicId: actor.clinicId,
      branchId,
      membershipId: staffId,
      vendorId: vendor?.id ?? null,
      vendorGstin: vendor?.gstin ?? null,
      category: input.category,
      description: input.description,
      billNumber: billNumber ?? null,
      billDate,
      amountPaise,
      gstPaise,
      recordedAt: new Date(),
    });
    if (payment) {
      await pay(tx, { clinicId: actor.clinicId, branchId, staffId, expenseId, today }, payment);
    }
    return {
      result: { expenseId },
      audit: [
        {
          entityType: 'expense',
          entityId: expenseId,
          after: {
            category: input.category,
            description: input.description,
            billDate,
            amountPaise,
            gstPaise,
            ...(vendor && { vendor: vendor.name }),
            ...(payment && { paidPaise: payment.amountPaise, method: payment.method }),
          },
        },
      ],
    };
  },
});

/** Which of these payments have been struck off. */
async function struckAmong(tx: TenantTx, paid: readonly { id: string }[]) {
  const strikes = await strikesOf(
    tx,
    paid.map((one) => one.id),
  );
  return new Set(strikes.map((one) => one.paymentId));
}

export const payExpense = defineCommand({
  permission: may.payVendors,
  input: payExpenseInput,
  async run({ tx, actor, input }) {
    const { staffId } = staffOf(actor);
    const { expenseId, branchId } = input;
    await holdPatients(tx);
    await branchOfStaff(tx, staffId, branchId);
    const expense = await expenseById(tx, expenseId);
    if (!expense) throw new AppError('not_found', 'That expense was not found.');
    const paid = await paymentsOfExpense(tx, expenseId);
    const struck = await struckAmong(tx, paid);
    const { duePaise } = expenseStanding(
      expense.amountPaise,
      paid.map((one) => ({ amountPaise: one.amountPaise, struck: struck.has(one.id) })),
      (await strikeOfExpense(tx, expenseId)) !== undefined,
    );
    if (input.amountPaise > duePaise) {
      throw new AppError('conflict', 'That is more than is owed on it now.');
    }
    const today = todayInIndia(new Date());
    await pay(tx, { clinicId: actor.clinicId, branchId, staffId, expenseId, today }, input);
    return {
      result: { expenseId },
      audit: [
        {
          entityType: 'expense',
          entityId: expenseId,
          after: { paidPaise: input.amountPaise, method: input.method },
        },
      ],
    };
  },
});

export const strikeExpense = defineCommand({
  permission: may.strikeExpenses,
  input: strikeExpenseInput,
  async run({ tx, actor, input: { kind, id, reason } }) {
    const { staffId } = staffOf(actor);
    await holdPatients(tx);
    const payment = kind === 'payment' ? await expensePaymentById(tx, id) : undefined;
    const expense = await expenseById(tx, payment?.expenseId ?? id);
    if (!expense || (kind === 'payment' && !payment)) {
      throw new AppError('not_found', 'That entry was not found.');
    }
    await branchOfStaff(tx, staffId, expense.branchId);
    const paid = await paymentsOfExpense(tx, expense.id);
    const struck = await struckAmong(tx, paid);
    const already = payment
      ? struck.has(payment.id)
      : (await strikeOfExpense(tx, expense.id)) !== undefined;
    if (already) throw new AppError('conflict', 'It is already struck off.');
    if (!payment && paid.some((one) => !struck.has(one.id))) {
      throw new AppError('conflict', 'Strike off its payments first.');
    }
    await addExpenseStrike(tx, {
      clinicId: actor.clinicId,
      ...(payment ? { paymentId: payment.id } : { expenseId: expense.id }),
      membershipId: staffId,
      reason,
      struckAt: new Date(),
    });
    return {
      result: { expenseId: expense.id },
      audit: [
        {
          entityType: 'expense',
          entityId: expense.id,
          after: {
            struck: kind,
            amountPaise: payment?.amountPaise ?? expense.amountPaise,
            reason,
          },
        },
      ],
    };
  },
});
