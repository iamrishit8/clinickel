/** The price list, GST registrations and issuing bills. An issued bill is never edited. */
import {
  issueBillInput,
  MAX_BILL_PAISE,
  saveServiceInput,
  setGstinInput,
  type BillLineInput,
} from '@clinickel/contracts';
import {
  AppError,
  BILLING_PERMISSIONS as may,
  billDocument,
  billLine,
  billNumber,
  billSeries,
  billTotals,
  financialYear,
  isGstin,
  todayInIndia,
  type Charge,
  type IssuingPoint,
} from '@clinickel/core';
import {
  addBill,
  addService,
  changeService,
  findClinic,
  findMembership,
  lastBillSequence,
  listBranches,
  listDoctorProfiles,
  listMemberships,
  listServices,
  listTaxRegistrations,
  setTaxRegistration,
  type ServiceRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients, inUse } from '../patients/commands.ts';
import { defineCommand, staffOf } from '../pipeline/command.ts';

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
async function charges(tx: TenantTx, lines: BillLineInput[]): Promise<Charge[]> {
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

/** `point` numbers this server's bills apart from the other's, so neither waits for it. */
export const issueBill = (point: IssuingPoint) =>
  defineCommand({
    permission: may.issueBills,
    input: issueBillInput,
    async run({ tx, actor, input }) {
      const { staffId } = staffOf(actor);
      // Held, so that numbers are consecutive and a merge cannot move the patient meanwhile.
      await holdPatients(tx);
      const patient = await inUse(tx, input.patientId);
      const clinic = await findClinic(tx);
      const member = await findMembership(tx, staffId);
      const branch = (await listBranches(tx)).find((one) => one.id === input.branchId);
      if (!clinic || !branch?.active) {
        throw new AppError('not_found', 'That branch was not found.');
      }
      if (member && member.branches !== 'all' && !member.branches.includes(branch.id)) {
        throw new AppError('forbidden', 'You do not work at that branch.');
      }
      const gstin =
        (await listTaxRegistrations(tx)).find((one) => one.branchId === branch.id)?.gstin ?? null;
      const lines = (await charges(tx, input.lines)).map((one) => billLine(one, gstin !== null));
      const totals = billTotals(lines);
      if (totals.totalPaise > MAX_BILL_PAISE) {
        throw new AppError('validation_failed', 'The bill is too large.');
      }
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
        ...totals,
      });
      return {
        result: { billId, number },
        audit: [
          {
            entityType: 'bill',
            entityId: patient.id,
            after: {
              number,
              date,
              items: lines.map((line) => `${line.quantity} × ${line.description}`),
              ...totals,
            },
          },
        ],
      };
    },
  });
