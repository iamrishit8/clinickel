/** The price list, issued bills and what has been paid. Run through `query`. */
import {
  billsOnInput,
  DISCOUNT_ROLES,
  type Dues,
  type Refund,
  patientInput,
  upiQrInput,
  upiStatusInput,
  type Bill,
  type DayBills,
  type PatientBills,
  type Payment,
  type UpiQr,
  type UpiStatus,
  type PriceList,
} from '@clinickel/contracts';
import type { UpiGateway } from '@clinickel/adapters';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  countsAsMoney,
  discountLimit,
  mayBeStruckOff,
  newId,
  todayInIndia,
  upiLink,
} from '@clinickel/core';
import {
  billById,
  billsByIds,
  billsWithDues,
  billsOn,
  currentPatients,
  findClinic,
  discountDecisionsFor,
  findMembership,
  listDiscountLimits,
  currentPatientsById,
  listBranches,
  listDoctorProfiles,
  listMemberships,
  listServices,
  listTaxRegistrations,
  listUpiAccounts,
  paymentsOn,
  refundsOn,
  uncheckedPayments,
  type BillRow,
  type PaymentRow,
  type RefundRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { defineQuery, staffOf } from '../pipeline/command.ts';
import { askGateway } from './gateway.ts';
import { moneyOf, standings, withState, type StatedPayment } from './standing.ts';

/** The most bills with dues sent at once: the oldest, which are the ones to chase. */
const MAX_DUES = 200;

export const readPriceList = defineQuery({
  permission: may.listServices,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const member = await findMembership(tx, staffOf(actor).staffId);
    const staff = await listMemberships(tx);
    const profiles = await listDoctorProfiles(tx);
    const registrations = await listTaxRegistrations(tx);
    const accounts = await listUpiAccounts(tx);
    const limits = await listDiscountLimits(tx);
    const result: PriceList = {
      today: todayInIndia(new Date()),
      services: (await listServices(tx)).map(
        ({ id, name, kind, pricePaise, gstRate, taxCode, active }) => ({
          id,
          name,
          kind,
          pricePaise,
          gstRate,
          taxCode,
          active,
        }),
      ),
      consultations: staff
        .filter((one) => one.active && one.roles.includes('doctor'))
        .flatMap((one) => {
          const profile = profiles.find((each) => each.staffId === one.id);
          if (!profile) return [];
          const { consultationFeePaise, followUpFeePaise } = profile;
          return [{ doctorId: one.id, name: one.fullName, consultationFeePaise, followUpFeePaise }];
        }),
      discountLimitPercent: discountLimit(staffOf(actor).roles, limits),
      discountLimits: DISCOUNT_ROLES.map((role) => ({
        role,
        maxPercent: limits.find((one) => one.role === role)?.maxPercent ?? 0,
      })),
      branches: (await listBranches(tx))
        .filter(
          (one) =>
            one.active &&
            (!member || member.branches === 'all' || member.branches.includes(one.id)),
        )
        .map((one) => ({
          id: one.id,
          name: one.name,
          gstin: registrations.find((each) => each.branchId === one.id)?.gstin ?? null,
          upiId: accounts.find((each) => each.branchId === one.id)?.upiId ?? null,
        })),
    };
    return { result, viewed: [] };
  },
});

const names = async (tx: TenantTx) =>
  new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));

async function shownPayments(tx: TenantTx, rows: StatedPayment[]): Promise<Payment[]> {
  const staff = await names(tx);
  const patientIds = [...new Set(rows.map((row) => row.patientId))];
  const patients = await currentPatientsById(tx, patientIds);
  const numbers = new Map<string, string>();
  for (const billId of new Set(rows.flatMap((row) => row.billId ?? []))) {
    const bill = await billById(tx, billId);
    if (bill) numbers.set(billId, bill.number);
  }
  return rows.map((row) => ({
    id: row.id,
    patientId: row.patientId,
    patientName: patients.get(row.patientId)?.fullName ?? null,
    billId: row.billId,
    billNumber: row.billId ? (numbers.get(row.billId) ?? null) : null,
    method: row.method,
    amountPaise: row.amountPaise,
    reference: row.reference,
    state: row.state,
    date: row.date,
    receivedAt: row.receivedAt.toISOString(),
    receivedBy: staff.get(row.membershipId) ?? null,
    mayStrike: mayBeStruckOff(row),
    struckReason: row.struckReason,
  }));
}

async function shownRefunds(tx: TenantTx, rows: RefundRow[]): Promise<Refund[]> {
  const staff = await names(tx);
  const patients = await currentPatientsById(tx, [...new Set(rows.map((row) => row.patientId))]);
  return rows.map((row) => ({
    id: row.id,
    patientId: row.patientId,
    patientName: patients.get(row.patientId)?.fullName ?? null,
    method: row.method,
    amountPaise: row.amountPaise,
    reference: row.reference,
    reason: row.reason,
    date: row.date,
    refundedAt: row.refundedAt.toISOString(),
    refundedBy: staff.get(row.membershipId) ?? null,
  }));
}

async function shown(tx: TenantTx, rows: BillRow[]): Promise<Bill[]> {
  const staff = await names(tx);
  const stood = await standings(tx, rows);
  const approvals = await discountDecisionsFor(
    tx,
    rows.flatMap((row) => row.discountRequestId ?? []),
  );
  const paid = await shownPayments(
    tx,
    stood.flatMap((one) => one.payments),
  );
  return stood.map(({ bill: row, creditNote, standing }) => ({
    id: row.id,
    number: row.number,
    date: row.date,
    issuedAt: row.issuedAt.toISOString(),
    patientId: row.patientId,
    branchId: row.branchId,
    document: row.document,
    lines: row.lines,
    sheet: row.sheet,
    totalPaise: row.totalPaise,
    taxablePaise: row.taxablePaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    issuedBy: staff.get(row.membershipId) ?? null,
    discountPaise: row.discountPaise,
    discountReason: row.discountReason,
    discountApprovedBy:
      staff.get(
        approvals.find((one) => one.approved && one.requestId === row.discountRequestId)
          ?.membershipId ?? '',
      ) ?? null,
    standing,
    payments: paid.filter((one) => one.billId === row.id),
    creditNote: creditNote
      ? {
          number: creditNote.number,
          date: creditNote.date,
          issuedAt: creditNote.issuedAt.toISOString(),
          reason: creditNote.reason,
          issuedBy: staff.get(creditNote.membershipId) ?? null,
        }
      : null,
  }));
}

const viewed = (rows: readonly (BillRow | PaymentRow | RefundRow)[]) =>
  [...new Set(rows.map((row) => row.patientId))].map((entityId) => ({
    entityType: 'bill',
    entityId,
  }));

export const readDayBills = defineQuery({
  permission: may.readBills,
  input: billsOnInput,
  async run({ tx, input }) {
    const today = todayInIndia(new Date());
    const date = input.date ?? today;
    const rows = await billsOn(tx, date);
    const unchecked = await uncheckedPayments(tx);
    const collected = { cash: 0, upi: 0, card: 0 };
    for (const one of await withState(tx, await paymentsOn(tx, date))) {
      if (countsAsMoney(one.state)) collected[one.method] += one.amountPaise;
    }
    const returned = await refundsOn(tx, date);
    const result: DayBills = {
      today,
      bills: await shown(tx, rows),
      collected,
      toVerify: await shownPayments(tx, await withState(tx, unchecked)),
      refunds: await shownRefunds(tx, returned),
    };
    return { result, viewed: viewed([...rows, ...unchecked, ...returned]) };
  },
});

export const readPatientBills = defineQuery({
  permission: may.readBills,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const money = await moneyOf(tx, patient.id);
    const result: PatientBills = {
      today: todayInIndia(new Date()),
      bills: await shown(
        tx,
        money.bills.map((one) => one.bill),
      ),
      advanceHeldPaise: money.heldPaise,
      refundablePaise: money.refundablePaise,
      advances: await shownPayments(tx, money.advances),
      refunds: await shownRefunds(tx, money.refunds),
    };
    return { result, viewed: [{ entityType: 'bill', entityId: patient.id }] };
  },
});

/** Every bill with money still to pay, across days. */
export const readDues = defineQuery({
  permission: may.readBills,
  input: z.strictObject({}),
  async run({ tx }) {
    const owing = await billsWithDues(tx);
    const rows = await billsByIds(
      tx,
      owing.slice(0, MAX_DUES).map((one) => one.id),
    );
    const result: Dues = {
      today: todayInIndia(new Date()),
      bills: await shown(tx, rows),
      count: owing.length,
      totalDuePaise: owing.reduce((sum, one) => sum + one.duePaise, 0),
    };
    return { result, viewed: viewed(rows) };
  },
});

/** A QR code for one amount. Nothing is recorded until the payment is taken. */
export const readUpiQr = (upi: UpiGateway | undefined) =>
  defineQuery({
    permission: may.takePayments,
    input: upiQrInput,
    async run({ tx, input: { branchId, amountPaise } }) {
      const upiId = (await listUpiAccounts(tx)).find((one) => one.branchId === branchId)?.upiId;
      const clinic = await findClinic(tx);
      if (!upiId || !clinic) {
        throw new AppError('conflict', 'This branch has no UPI ID.');
      }
      const reference = `CK${newId().replaceAll('-', '').slice(-20).toUpperCase()}`;
      const parts = { upiId, payeeName: clinic.name, amountPaise, reference };
      // With the gateway away, the clinic's own code still takes money, to be checked by a person.
      const made = await upi?.create(parts).catch(() => undefined);
      const result: UpiQr = {
        upiRequest: reference,
        link: made?.link ?? upiLink(parts),
        confirms: made !== undefined,
      };
      return { result, viewed: [] };
    },
  });

export const readUpiStatus = (upi: UpiGateway | undefined) =>
  defineQuery({
    permission: may.takePayments,
    input: upiStatusInput,
    async run({ input: { upiRequest, amountPaise } }) {
      const answer = await askGateway(upi, upiRequest);
      let status: UpiStatus = 'unknown';
      if (answer) {
        status = answer.status === 'paid' && answer.amountPaise === amountPaise ? 'paid' : 'unpaid';
      }
      return { result: { status }, viewed: [] };
    },
  });
