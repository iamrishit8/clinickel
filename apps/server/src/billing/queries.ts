/** The price list, issued bills and what has been paid. Run through `query`. */
import {
  billsOnInput,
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
  billStanding,
  newId,
  todayInIndia,
  upiLink,
} from '@clinickel/core';
import {
  advanceUsesForBills,
  billById,
  billsFor,
  billsOn,
  currentPatients,
  findClinic,
  findMembership,
  currentPatientsById,
  listBranches,
  listDoctorProfiles,
  listMemberships,
  listServices,
  listTaxRegistrations,
  listUpiAccounts,
  patientGroup,
  paymentsForBills,
  paymentsOn,
  uncheckedPayments,
  type BillRow,
  type PaymentRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { defineQuery, staffOf } from '../pipeline/command.ts';
import { askGateway } from './gateway.ts';
import { advanceOf, withState, type StatedPayment } from './standing.ts';

export const readPriceList = defineQuery({
  permission: may.listServices,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const member = await findMembership(tx, staffOf(actor).staffId);
    const staff = await listMemberships(tx);
    const profiles = await listDoctorProfiles(tx);
    const registrations = await listTaxRegistrations(tx);
    const accounts = await listUpiAccounts(tx);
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
  }));
}

async function shown(tx: TenantTx, rows: BillRow[]): Promise<Bill[]> {
  const staff = await names(tx);
  const ids = rows.map((row) => row.id);
  const paid = await shownPayments(tx, await withState(tx, await paymentsForBills(tx, ids)));
  const used = await advanceUsesForBills(tx, ids);
  return rows.map((row) => {
    const payments = paid.filter((one) => one.billId === row.id);
    const fromAdvance = used
      .filter((one) => one.billId === row.id)
      .reduce((sum, one) => sum + one.amountPaise, 0);
    return {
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
      standing: billStanding(row.totalPaise, payments, fromAdvance),
      payments,
    };
  });
}

const viewed = (rows: readonly (BillRow | PaymentRow)[]) =>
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
      if (one.state !== 'not-received') collected[one.method] += one.amountPaise;
    }
    const result: DayBills = {
      today,
      bills: await shown(tx, rows),
      collected,
      toVerify: await shownPayments(tx, await withState(tx, unchecked)),
    };
    return { result, viewed: viewed([...rows, ...unchecked]) };
  },
});

export const readPatientBills = defineQuery({
  permission: may.readBills,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const records = await patientGroup(tx, patient.id);
    const rows = await billsFor(
      tx,
      records.map((record) => record.id),
    );
    const { advances, heldPaise } = await advanceOf(tx, patient.id);
    const result: PatientBills = {
      today: todayInIndia(new Date()),
      bills: await shown(tx, rows),
      advanceHeldPaise: heldPaise,
      advances: await shownPayments(tx, advances),
    };
    return { result, viewed: [{ entityType: 'bill', entityId: patient.id }] };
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
