/** The price list and issued bills. Run through `query`. */
import {
  billsOnInput,
  patientInput,
  type Bill,
  type Bills,
  type PriceList,
} from '@clinickel/contracts';
import { AppError, BILLING_PERMISSIONS as may, todayInIndia } from '@clinickel/core';
import {
  billsFor,
  billsOn,
  currentPatients,
  findMembership,
  listBranches,
  listDoctorProfiles,
  listMemberships,
  listServices,
  listTaxRegistrations,
  patientGroup,
  type BillRow,
  type TenantTx,
} from '@clinickel/db';
import { z } from 'zod';
import { defineQuery, staffOf } from '../pipeline/command.ts';

export const readPriceList = defineQuery({
  permission: may.listServices,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const member = await findMembership(tx, staffOf(actor).staffId);
    const staff = await listMemberships(tx);
    const profiles = await listDoctorProfiles(tx);
    const registrations = await listTaxRegistrations(tx);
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
        })),
    };
    return { result, viewed: [] };
  },
});

async function shown(tx: TenantTx, rows: BillRow[]): Promise<Bill[]> {
  const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    date: row.date,
    issuedAt: row.issuedAt.toISOString(),
    patientId: row.patientId,
    document: row.document,
    lines: row.lines,
    sheet: row.sheet,
    totalPaise: row.totalPaise,
    taxablePaise: row.taxablePaise,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    issuedBy: staff.get(row.membershipId) ?? null,
  }));
}

const viewed = (rows: BillRow[]) =>
  [...new Set(rows.map((row) => row.patientId))].map((entityId) => ({
    entityType: 'bill',
    entityId,
  }));

export const readDayBills = defineQuery({
  permission: may.readBills,
  input: billsOnInput,
  async run({ tx, input }) {
    const today = todayInIndia(new Date());
    const rows = await billsOn(tx, input.date ?? today);
    const result: Bills = { today, bills: await shown(tx, rows) };
    return { result, viewed: viewed(rows) };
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
    const result: Bills = { today: todayInIndia(new Date()), bills: await shown(tx, rows) };
    return { result, viewed: [{ entityType: 'bill', entityId: patient.id }] };
  },
});
