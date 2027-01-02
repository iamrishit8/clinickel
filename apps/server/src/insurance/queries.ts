/** Reading claims, what a doctor may release to one, and everything printed for one. */
import {
  claimInput,
  patientInput,
  type ClaimPack,
  type OpenClaims,
  type PatientInsurance,
  type ReleaseChoices,
} from '@clinickel/contracts';
import {
  AppError,
  currentVersions,
  holdsBills,
  INSURANCE_PERMISSIONS as may,
  isAllowed,
  todayInIndia,
} from '@clinickel/core';
import {
  billsByIds,
  billsFor,
  cancellationsOf,
  certificatesFor,
  claimById,
  claimReleasesFor,
  claimsFor,
  creditNotesForBills,
  currentPatients,
  findClinic,
  findMembership,
  listClaims,
  patientGroup,
  policiesFor,
  signedFor,
  type ClaimRow,
  type TenantTx,
} from '@clinickel/db';
import * as z from 'zod';
import { standings } from '../billing/standing.ts';
import { shownCertificate } from '../certificates/queries.ts';
import { asWritten } from '../prescribing/prescriptions.ts';
import { defineQuery } from '../pipeline/command.ts';
import { claimedBill, shownClaims, staffNames } from './read.ts';

const viewed = (patientIds: readonly string[]) =>
  [...new Set(patientIds)].map((entityId) => ({ entityType: 'claim', entityId }));

export const readPatientInsurance = defineQuery({
  permission: may.readClaims,
  input: patientInput,
  async run({ tx, actor, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const ids = (await patientGroup(tx, patient.id)).map((record) => record.id);
    const policies = await policiesFor(tx, ids);
    const claims = await shownClaims(
      tx,
      await claimsFor(tx, ids),
      isAllowed(actor, may.printClaims),
    );
    const taken = new Set(
      claims
        .filter((one) => holdsBills(one.status))
        .flatMap((one) => one.bills.map((bill) => bill.id)),
    );
    const bills = (await billsFor(tx, ids)).filter(
      (one) => !taken.has(one.id) && one.totalPaise > 0,
    );
    const cancelled = new Set(
      (
        await creditNotesForBills(
          tx,
          bills.map((one) => one.id),
        )
      ).map((one) => one.billId),
    );
    const result: PatientInsurance = {
      today: todayInIndia(new Date()),
      policies: policies.map((row) => ({
        id: row.id,
        patientId: row.patientId,
        insurer: row.insurer,
        tpa: row.tpa,
        policyNumber: row.policyNumber,
        memberId: row.memberId,
        holderName: row.holderName,
        relation: row.relation,
        employer: row.employer,
        validFrom: row.validFrom,
        validTo: row.validTo,
        active: row.active,
      })),
      claims,
      // The dates of cover are the chosen policy's, so the screen works them out.
      claimable: bills
        .filter((one) => !cancelled.has(one.id))
        .map((one) => claimedBill(one, false, { validFrom: null, validTo: null })),
    };
    return { result, viewed: viewed([patient.id]) };
  },
});

export const readOpenClaims = defineQuery({
  permission: may.readClaims,
  input: z.strictObject({}),
  async run({ tx, actor }) {
    const claims = await shownClaims(tx, await listClaims(tx), isAllowed(actor, may.printClaims));
    const result: OpenClaims = {
      today: todayInIndia(new Date()),
      claims: claims.filter((one) => one.status !== 'paid' && one.status !== 'withdrawn'),
    };
    return { result, viewed: viewed(result.claims.map((one) => one.patientId)) };
  },
});

async function claimAndRecords(tx: TenantTx, claimId: string) {
  const claim = await claimById(tx, claimId);
  if (!claim) throw new AppError('not_found', 'That claim was not found.');
  const ids = (await patientGroup(tx, claim.patientId)).map((record) => record.id);
  return { claim, ids };
}

const latestRelease = async (tx: TenantTx, claim: ClaimRow) =>
  (await claimReleasesFor(tx, [claim.id])).at(-1);

export const readReleaseChoices = defineQuery({
  permission: may.releaseToClaims,
  input: claimInput,
  async run({ tx, input }) {
    const { claim, ids } = await claimAndRecords(tx, input.claimId);
    const release = await latestRelease(tx, claim);
    const signed = currentVersions(await signedFor(tx, ids)).filter((one) => one.items.length > 0);
    const certificates = await certificatesFor(tx, ids);
    const cancelled = new Set(
      (
        await cancellationsOf(
          tx,
          certificates.map((one) => one.id),
        )
      ).map((one) => one.certificateId),
    );
    const result: ReleaseChoices = {
      diagnosis: release?.diagnosis ?? null,
      prescriptions: signed.map((row) => ({
        id: row.id,
        date: row.date,
        doctor: row.sheet.doctor.name,
        medicines: row.items.map((line) => line.brand ?? line.salts.map((s) => s.name).join(' + ')),
        chosen: release?.prescriptionIds.includes(row.id) ?? false,
      })),
      certificates: certificates
        .filter((row) => !cancelled.has(row.id))
        .map((row) => ({
          id: row.id,
          date: row.date,
          kind: row.content.kind,
          chosen: release?.certificateIds.includes(row.id) ?? false,
        })),
    };
    return { result, viewed: viewed([claim.patientId]) };
  },
});

export const readClaimPack = defineQuery({
  permission: may.printClaims,
  input: claimInput,
  async run({ tx, input }) {
    const { claim, ids } = await claimAndRecords(tx, input.claimId);
    const [shown] = await shownClaims(tx, [claim], true);
    const [patient] = await currentPatients(tx, [claim.patientId]);
    const clinic = await findClinic(tx);
    if (!shown || !patient || !clinic) throw new AppError('not_found', 'That claim was not found.');
    if (shown.bills.some((one) => one.cancelled)) {
      throw new AppError(
        'conflict',
        'A bill on this claim has been cancelled. Withdraw the claim and prepare another.',
      );
    }
    const bills = await standings(tx, await billsByIds(tx, claim.billIds));

    const release = await latestRelease(tx, claim);
    const doctor = release && (await findMembership(tx, release.membershipId));
    const current = new Set(
      currentVersions(await signedFor(tx, ids))
        .filter((one) => one.items.length > 0)
        .map((one) => one.id),
    );
    const prescriptions = (await signedFor(tx, ids)).filter(
      (row) => current.has(row.id) && release?.prescriptionIds.includes(row.id),
    );
    const released = (await certificatesFor(tx, ids)).filter((row) =>
      release?.certificateIds.includes(row.id),
    );
    const cancellations = await cancellationsOf(
      tx,
      released.map((one) => one.id),
    );
    const staff = await staffNames(tx);
    const certificates = released
      .map((row) => shownCertificate(row, cancellations, staff))
      .filter((one) => !one.cancelled);
    const wanted = release ? release.prescriptionIds.length + release.certificateIds.length : 0;

    const result: ClaimPack = {
      claim: shown,
      clinicName: clinic.name,
      patient: {
        name: patient.fullName,
        sex: patient.sex,
        dateOfBirth: patient.dateOfBirth,
        dateOfBirthEstimated: patient.dateOfBirthEstimated,
        phone: patient.phone,
      },
      bills: bills
        .toSorted((a, b) => a.bill.issuedAt.getTime() - b.bill.issuedAt.getTime())
        .map(({ bill, standing }) => ({
          id: bill.id,
          number: bill.number,
          date: bill.date,
          document: bill.document,
          sheet: bill.sheet,
          lines: bill.lines,
          totalPaise: bill.totalPaise,
          discountPaise: bill.discountPaise,
          // Advance used on the bill is already counted in this.
          paidPaise: standing.paidPaise,
        })),
      doctor: doctor
        ? { name: doctor.fullName, registrationNumber: doctor.registrationNumber }
        : null,
      diagnosis: release?.diagnosis ?? null,
      prescriptions: prescriptions.map((row) => ({
        id: row.id,
        date: row.date,
        version: row.version,
        signedAt: row.signedAt.toISOString(),
        prescription: asWritten(row),
        safety: row.safety,
        sheet: row.sheet,
      })),
      certificates,
      leftOut: wanted - prescriptions.length - certificates.length,
    };
    return { result, viewed: viewed([claim.patientId]) };
  },
});
