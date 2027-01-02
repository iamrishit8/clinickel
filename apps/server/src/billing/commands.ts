/**
 * The price list, GST and UPI registrations, issuing bills and taking money. Bills, payments and
 * checks are only ever added.
 */
import {
  cancelBillInput,
  checkPaymentInput,
  issueBillInput,
  MAX_BILL_PAISE,
  refundInput,
  strikePaymentInput,
  saveServiceInput,
  setGstinInput,
  setUpiIdInput,
  takePaymentInput,
  type BillLineInput,
  type PaymentPartInput,
} from '@clinickel/contracts';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  billDocument,
  billLines,
  billNumber,
  billSeries,
  billTotals,
  creditNoteSeries,
  discountLimit,
  financialYear,
  isGstin,
  isUpiId,
  looksLikeCardNumber,
  mayBeStruckOff,
  mostDiscount,
  type Actor,
  refusePayment,
  todayInIndia,
  type Charge,
  type IssuingPoint,
} from '@clinickel/core';
import {
  addAdvanceUse,
  addBill,
  addCreditNote,
  addRefund,
  creditNotesForBills,
  lastCreditNoteSequence,
  addPaymentCheck,
  addPayments,
  addService,
  billById,
  checksOn,
  paymentById,
  setUpiAccount,
  listUpiAccounts,
  upiRequestUsed,
  changeService,
  findClinic,
  findMembership,
  lastBillSequence,
  listBranches,
  listDiscountLimits,
  listDoctorProfiles,
  listMemberships,
  listServices,
  listTaxRegistrations,
  setTaxRegistration,
  type ServiceRow,
  type TenantTx,
} from '@clinickel/db';
import type { UpiGateway } from '@clinickel/adapters';
import { holdPatients, inUse } from '../patients/commands.ts';
import { defineCommand, staffOf, type AuditedRecord } from '../pipeline/command.ts';
import { askGateway } from './gateway.ts';
import { moneyOf, standings, withState } from './standing.ts';

/** Human health services, which the law exempts from GST. */
const CONSULTATION_CODE = '999312';

const logged = ({ name, kind, pricePaise, gstRate, taxCode, active }: ServiceRow) => ({
  name,
  kind,
  pricePaise,
  gstRate,
  taxCode,
  active,
});

export const saveService = defineCommand({
  permission: may.saveServices,
  input: saveServiceInput,
  async run({ tx, actor, input }) {
    const { serviceId, ...item } = input;
    // Held, so that two saves cannot both find a name free.
    await holdPatients(tx);
    const all = await listServices(tx);
    const before = all.find((one) => one.id === serviceId);
    if (serviceId && !before) throw new AppError('not_found', 'That item was not found.');
    const name = item.name.toLowerCase();
    if (
      item.active &&
      all.some((one) => one.active && one.id !== serviceId && one.name.toLowerCase() === name)
    ) {
      throw new AppError('conflict', 'The price list already has an item of that name.');
    }
    let id = serviceId;
    if (id) await changeService(tx, id, item);
    else id = await addService(tx, { clinicId: actor.clinicId, ...item });
    return {
      result: { serviceId: id },
      audit: [
        {
          entityType: 'service',
          entityId: id,
          ...(before && { before: logged(before) }),
          after: { ...item },
        },
      ],
    };
  },
});

export const setGstin = defineCommand({
  permission: may.setGstin,
  input: setGstinInput,
  async run({ tx, actor, input: { branchId, gstin } }) {
    await holdPatients(tx);
    if (!(await listBranches(tx)).some((one) => one.id === branchId)) {
      throw new AppError('not_found', 'That branch was not found.');
    }
    if (gstin !== null && !isGstin(gstin)) {
      throw new AppError('validation_failed', 'That is not a valid GSTIN.');
    }
    const before = (await listTaxRegistrations(tx)).find((one) => one.branchId === branchId);
    await setTaxRegistration(tx, { clinicId: actor.clinicId, branchId, gstin });
    return {
      result: { branchId },
      audit: [
        {
          entityType: 'tax_registration',
          entityId: branchId,
          before: { gstin: before?.gstin ?? null },
          after: { gstin },
        },
      ],
    };
  },
});

/** The charge for each line, priced from the clinic's own lists and never from the request. */
export async function charges(tx: TenantTx, lines: BillLineInput[]): Promise<Charge[]> {
  const services = await listServices(tx);
  const profiles = await listDoctorProfiles(tx);
  const staff = await listMemberships(tx);
  return lines.map((line) => {
    let charge: Charge;
    if (line.kind === 'service') {
      const item = services.find((one) => one.id === line.serviceId && one.active);
      if (!item) throw new AppError('conflict', 'An item is no longer on the price list.');
      charge = {
        description: item.name,
        taxCode: item.taxCode,
        quantity: line.quantity,
        unitPricePaise: item.pricePaise,
        gstRate: item.gstRate,
      };
    } else {
      const doctor = staff.find((one) => one.id === line.doctorId && one.active);
      const profile = profiles.find((one) => one.staffId === line.doctorId);
      if (!doctor || !profile) throw new AppError('conflict', 'That doctor has no fee set.');
      charge = {
        description: `${line.followUp ? 'Follow-up consultation' : 'Consultation'}, ${doctor.fullName}`,
        taxCode: CONSULTATION_CODE,
        quantity: line.quantity,
        unitPricePaise: line.followUp ? profile.followUpFeePaise : profile.consultationFeePaise,
        gstRate: null,
      };
    }
    if (charge.unitPricePaise !== line.pricePaise) {
      throw new AppError('conflict', 'A price has changed. Check the bill again.');
    }
    return charge;
  });
}

/** The branch, if it is open and the person works there. */
export async function branchOfStaff(tx: TenantTx, staffId: string, branchId: string) {
  const member = await findMembership(tx, staffId);
  const branch = (await listBranches(tx)).find((one) => one.id === branchId);
  if (!branch?.active) throw new AppError('not_found', 'That branch was not found.');
  if (member && member.branches !== 'all' && !member.branches.includes(branch.id)) {
    throw new AppError('forbidden', 'You do not work at that branch.');
  }
  return branch;
}

function noCardNumber(reference: string | undefined) {
  if (reference && looksLikeCardNumber(reference)) {
    throw new AppError('validation_failed', 'Never enter a card number. Use the slip number.');
  }
}

export interface NewBill {
  patientId: string;
  branchId: string;
  lines: BillLineInput[];
  discount?: { paise: number; reason: string; requestId?: string } | undefined;
}

/** The charges before any discount, and their sum, which the discount may not pass. */
export async function priced(tx: TenantTx, lines: BillLineInput[], discountPaise = 0) {
  const found = await charges(tx, lines);
  const grossPaise = found.reduce((sum, one) => sum + one.unitPricePaise * one.quantity, 0);
  if (grossPaise > MAX_BILL_PAISE) {
    throw new AppError('validation_failed', 'The bill is too large.');
  }
  if (discountPaise > grossPaise) {
    throw new AppError('validation_failed', 'The discount is more than the bill.');
  }
  return { charges: found, grossPaise };
}

/**
 * Numbers and adds a bill. The caller holds the clinic, so that numbers are consecutive and a merge
 * cannot move the patient meanwhile, and has checked that the discount may be given.
 */
export async function writeBill(tx: TenantTx, actor: Actor, point: IssuingPoint, input: NewBill) {
  const { staffId } = staffOf(actor);
  const patient = await inUse(tx, input.patientId);
  const clinic = await findClinic(tx);
  const branch = await branchOfStaff(tx, staffId, input.branchId);
  if (!clinic) throw new AppError('not_found', 'That clinic was not found.');
  const gstin =
    (await listTaxRegistrations(tx)).find((one) => one.branchId === branch.id)?.gstin ?? null;
  const { discount } = input;
  const discountPaise = discount?.paise ?? 0;
  const found = await priced(tx, input.lines, discountPaise);
  const lines = billLines(found.charges, gstin !== null, discountPaise);
  const totals = billTotals(lines);
  const now = new Date();
  const date = todayInIndia(now);
  const series = billSeries(branch.id, point);
  const year = financialYear(date);
  const sequence = (await lastBillSequence(tx, series, year)) + 1;
  const number = billNumber(series, year, sequence);
  const { name, address, city, state, pinCode, phone } = branch;
  const billId = await addBill(tx, {
    clinicId: actor.clinicId,
    patientId: patient.id,
    branchId: branch.id,
    membershipId: staffId,
    series,
    financialYear: year,
    sequence,
    number,
    date,
    issuedAt: now,
    document: billDocument(lines, gstin !== null),
    lines,
    sheet: {
      clinicName: clinic.name,
      branch: { name, address, city, state, pinCode, phone },
      gstin,
      patientName: patient.fullName,
    },
    discountPaise,
    discountReason: discount?.reason ?? null,
    discountRequestId: discount?.requestId ?? null,
    ...totals,
  });
  const audit: [AuditedRecord] = [
    {
      entityType: 'bill',
      entityId: patient.id,
      after: {
        number,
        date,
        items: lines.map((line) => `${line.quantity} × ${line.description}`),
        ...(discount && { discountPaise, discountReason: discount.reason }),
        ...totals,
      },
    },
  ];
  return { result: { billId, number }, audit };
}

/** `point` numbers this server's bills apart from the other's, so neither waits for it. */
export const issueBill = (point: IssuingPoint) =>
  defineCommand({
    permission: may.issueBills,
    input: issueBillInput,
    async run({ tx, actor, input }) {
      await holdPatients(tx);
      if (input.discount) {
        const { grossPaise } = await priced(tx, input.lines, input.discount.paise);
        const percent = discountLimit(staffOf(actor).roles, await listDiscountLimits(tx));
        if (input.discount.paise > mostDiscount(grossPaise, percent)) {
          throw new AppError('forbidden', 'That discount needs the owner’s approval.');
        }
      }
      return writeBill(tx, actor, point, input);
    },
  });

export const setUpiId = defineCommand({
  permission: may.setUpiId,
  input: setUpiIdInput,
  async run({ tx, actor, input: { branchId, upiId } }) {
    await holdPatients(tx);
    if (!(await listBranches(tx)).some((one) => one.id === branchId)) {
      throw new AppError('not_found', 'That branch was not found.');
    }
    if (upiId !== null && !isUpiId(upiId)) {
      throw new AppError('validation_failed', 'That is not a UPI ID.');
    }
    const before = (await listUpiAccounts(tx)).find((one) => one.branchId === branchId);
    await setUpiAccount(tx, { clinicId: actor.clinicId, branchId, upiId });
    return {
      result: { branchId },
      audit: [
        {
          entityType: 'upi_account',
          entityId: branchId,
          before: { upiId: before?.upiId ?? null },
          after: { upiId },
        },
      ],
    };
  },
});

const REFUSALS = {
  nothing: ['validation_failed', 'No amount was entered.'],
  'advance-without-bill': ['validation_failed', 'Advance can only be used on a bill.'],
  'over-due': ['conflict', 'That is more than is due on the bill.'],
  'over-advance': ['conflict', 'That is more advance than is held.'],
} as const;

/** What is stored for one way of paying. A UPI payment is received only if the gateway says so. */
async function received(tx: TenantTx, upi: UpiGateway | undefined, part: PaymentPartInput) {
  const { method, amountPaise, reference, upiRequest } = part;
  noCardNumber(reference);
  const base = { method, amountPaise, reference: reference ?? null };
  if (method !== 'upi') return { ...base, upiRequest: null, toVerify: false };
  if (upiRequest && (await upiRequestUsed(tx, upiRequest))) {
    throw new AppError('conflict', 'That UPI code’s payment is already recorded.');
  }
  const answer = upiRequest ? await askGateway(upi, upiRequest) : undefined;
  const paid = answer?.status === 'paid' && answer.amountPaise === amountPaise ? answer : undefined;
  return {
    ...base,
    reference: paid?.transactionId ?? base.reference,
    upiRequest: upiRequest ?? null,
    toVerify: !paid,
  };
}

export const takePayment = (upi: UpiGateway | undefined) =>
  defineCommand({
    permission: may.takePayments,
    input: takePaymentInput,
    async run({ tx, actor, input }) {
      const { staffId } = staffOf(actor);
      // The gateway is asked before the clinic is held, so a slow answer blocks nobody else.
      const parts = [];
      for (const part of input.parts) parts.push(await received(tx, upi, part));
      const requests = parts.flatMap((one) => one.upiRequest ?? []);
      if (new Set(requests).size !== requests.length) {
        throw new AppError('validation_failed', 'One UPI code was entered twice.');
      }
      // Held, so that two counters cannot both take what is due, or both use an advance.
      await holdPatients(tx);
      for (const request of requests) {
        if (await upiRequestUsed(tx, request)) {
          throw new AppError('conflict', 'That UPI code’s payment is already recorded.');
        }
      }
      const patient = await inUse(tx, input.patientId);
      const branch = await branchOfStaff(tx, staffId, input.branchId);
      const money = await moneyOf(tx, patient.id);
      const found = money.bills.find((one) => one.bill.id === input.billId);
      if (input.billId && !found) throw new AppError('not_found', 'That bill was not found.');
      if (found?.creditNote) throw new AppError('conflict', 'That bill has been cancelled.');
      const bill = found?.bill;
      const refusal = refusePayment({
        partsPaise: parts.map((one) => one.amountPaise),
        fromAdvancePaise: input.fromAdvancePaise,
        duePaise: found?.standing.duePaise,
        heldPaise: money.heldPaise,
      });
      if (refusal) {
        const [code, message] = REFUSALS[refusal];
        throw new AppError(code, message);
      }
      const now = new Date();
      const billId = bill?.id ?? null;
      const added =
        parts.length === 0
          ? []
          : await addPayments(
              tx,
              parts.map((one) => ({
                ...one,
                clinicId: actor.clinicId,
                patientId: patient.id,
                branchId: branch.id,
                membershipId: staffId,
                billId,
                date: todayInIndia(now),
                receivedAt: now,
              })),
            );
      if (billId && input.fromAdvancePaise > 0) {
        await addAdvanceUse(tx, {
          clinicId: actor.clinicId,
          patientId: patient.id,
          billId,
          membershipId: staffId,
          amountPaise: input.fromAdvancePaise,
          usedAt: now,
        });
      }
      return {
        result: {
          paymentIds: added.map((one) => one.id),
          toVerifyPaise: parts.reduce((sum, one) => sum + (one.toVerify ? one.amountPaise : 0), 0),
        },
        audit: [
          {
            entityType: 'payment',
            entityId: patient.id,
            after: {
              ...(bill ? { bill: bill.number } : { advance: true }),
              paid: parts.map(({ method, amountPaise, reference, toVerify }) => ({
                method,
                amountPaise,
                reference,
                toVerify,
              })),
              fromAdvancePaise: input.fromAdvancePaise,
            },
          },
        ],
      };
    },
  });

export const checkPayment = defineCommand({
  permission: may.checkPayments,
  input: checkPaymentInput,
  async run({ tx, actor, input: { paymentId, received: arrived } }) {
    await holdPatients(tx);
    const payment = await paymentById(tx, paymentId);
    if (!payment) throw new AppError('not_found', 'That payment was not found.');
    await branchOfStaff(tx, staffOf(actor).staffId, payment.branchId);
    if (!payment.toVerify || (await checksOn(tx, [paymentId])).length > 0) {
      throw new AppError('conflict', 'That payment has already been checked.');
    }
    await addPaymentCheck(tx, {
      clinicId: actor.clinicId,
      paymentId,
      membershipId: staffOf(actor).staffId,
      received: arrived,
      checkedAt: new Date(),
    });
    return {
      result: { paymentId },
      audit: [
        {
          entityType: 'payment',
          entityId: payment.patientId,
          after: { amountPaise: payment.amountPaise, received: arrived },
        },
      ],
    };
  },
});

/** Cancels a whole bill. What was paid on it is then held for the patient. */
export const cancelBill = (point: IssuingPoint) =>
  defineCommand({
    permission: may.cancelBills,
    input: cancelBillInput,
    async run({ tx, actor, input: { billId, reason } }) {
      const { staffId } = staffOf(actor);
      // Held, so that numbers are consecutive and no payment lands on the bill meanwhile.
      await holdPatients(tx);
      const bill = await billById(tx, billId);
      if (!bill) throw new AppError('not_found', 'That bill was not found.');
      await branchOfStaff(tx, staffId, bill.branchId);
      if ((await creditNotesForBills(tx, [billId])).length > 0) {
        throw new AppError('conflict', 'That bill is already cancelled.');
      }
      const now = new Date();
      const date = todayInIndia(now);
      const series = creditNoteSeries(bill.branchId, point);
      const year = financialYear(date);
      const sequence = (await lastCreditNoteSequence(tx, series, year)) + 1;
      const number = billNumber(series, year, sequence);
      const { patientId, branchId, totalPaise, taxablePaise, cgstPaise, sgstPaise } = bill;
      const [standing] = await standings(tx, [bill]);
      await addCreditNote(tx, {
        clinicId: actor.clinicId,
        billId,
        patientId,
        branchId,
        membershipId: staffId,
        series,
        financialYear: year,
        sequence,
        number,
        date,
        issuedAt: now,
        reason,
        totalPaise,
        taxablePaise,
        cgstPaise,
        sgstPaise,
      });
      return {
        result: { number, heldPaise: standing?.standing.paidPaise ?? 0 },
        audit: [
          {
            entityType: 'bill',
            entityId: patientId,
            after: { number: bill.number, creditNote: number, reason, totalPaise },
          },
        ],
      };
    },
  });

/** Gives back money held for the patient: never more than has been seen to arrive. */
export const refundMoney = defineCommand({
  permission: may.refundMoney,
  input: refundInput,
  async run({ tx, actor, input }) {
    const { staffId } = staffOf(actor);
    noCardNumber(input.reference);
    // Held, so that two counters cannot both give the same money back.
    await holdPatients(tx);
    const patient = await inUse(tx, input.patientId);
    const branch = await branchOfStaff(tx, staffId, input.branchId);
    const { refundablePaise } = await moneyOf(tx, patient.id);
    if (input.amountPaise > refundablePaise) {
      throw new AppError('conflict', 'That is more than is held to give back.');
    }
    const now = new Date();
    const { method, amountPaise, reason } = input;
    const reference = input.reference ?? null;
    const [added] = await addRefund(tx, {
      clinicId: actor.clinicId,
      patientId: patient.id,
      branchId: branch.id,
      membershipId: staffId,
      method,
      amountPaise,
      reference,
      reason,
      date: todayInIndia(now),
      refundedAt: now,
    });
    return {
      result: { refundId: added?.id ?? null },
      audit: [
        {
          entityType: 'refund',
          entityId: patient.id,
          after: { method, amountPaise, reference, reason },
        },
      ],
    };
  },
});

/** Strikes off a payment entered by mistake. The entry stays, and counts for nothing. */
export const strikePayment = defineCommand({
  permission: may.strikePayments,
  input: strikePaymentInput,
  async run({ tx, actor, input: { paymentId, reason } }) {
    await holdPatients(tx);
    const row = await paymentById(tx, paymentId);
    if (!row) throw new AppError('not_found', 'That payment was not found.');
    await branchOfStaff(tx, staffOf(actor).staffId, row.branchId);
    const [payment] = await withState(tx, [row]);
    if (!payment || !mayBeStruckOff(payment)) {
      throw new AppError('conflict', 'That payment cannot be struck off.');
    }
    const before = await moneyOf(tx, row.patientId);
    await addPaymentCheck(tx, {
      clinicId: actor.clinicId,
      paymentId,
      membershipId: staffOf(actor).staffId,
      received: false,
      reason,
      checkedAt: new Date(),
    });
    // Checked after the entry is made; refusing rolls it back.
    const after = await moneyOf(tx, row.patientId);
    if (after.heldPaise < 0 && after.heldPaise < before.heldPaise) {
      throw new AppError('conflict', 'That money has already been used or given back.');
    }
    return {
      result: { paymentId },
      audit: [
        {
          entityType: 'payment',
          entityId: row.patientId,
          after: { struckOff: true, method: row.method, amountPaise: row.amountPaise, reason },
        },
      ],
    };
  },
});
