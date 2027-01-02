/**
 * Signing: the prescription as the doctor sees it becomes a version that never changes. The safety
 * check runs again here, and what it finds must be what the doctor was shown.
 */
import { signPrescriptionInput, type PrescriptionSheet } from '@clinickel/contracts';
import {
  ageOn,
  AppError,
  findingsOf,
  lineProblems,
  noteStillOpen,
  overrideFor,
  PRESCRIPTION_PERMISSIONS as may,
  samePrescription,
  todayInIndia,
  unexplained,
  WEIGHT_ON_PRESCRIPTION_UNDER,
} from '@clinickel/core';
import {
  addSignedPrescription,
  findClinic,
  findLetterhead,
  findMembership,
  listBranches,
  listDoctorProfiles,
  patientGroup,
  signedFor,
  type PatientRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { recentWeight } from '../vitals/readings.ts';
import { defineCommand } from '../pipeline/command.ts';
import { asWritten, logged, writtenFor } from './prescriptions.ts';
import type { ReferenceFor } from './reference.ts';
import { reportFor } from './safety.ts';

/** Everything printed around the medicines, copied so that a reprint is what was signed. */
async function sheetFor(
  tx: TenantTx,
  staffId: string,
  patient: PatientRow,
  date: string,
): Promise<PrescriptionSheet> {
  const clinic = await findClinic(tx);
  const doctor = await findMembership(tx, staffId);
  if (!clinic || !doctor?.registrationNumber) {
    throw new AppError('validation_failed', 'A registration number is needed to sign.');
  }
  const letterhead = await findLetterhead(tx);
  const profile = (await listDoctorProfiles(tx)).find((one) => one.staffId === staffId);
  const child =
    patient.dateOfBirth && ageOn(patient.dateOfBirth, date) < WEIGHT_ON_PRESCRIPTION_UNDER;
  const weight = child ? await recentWeight(tx, patient.id, date) : null;
  return {
    ...(weight && { weight }),
    clinic: {
      name: clinic.name,
      tagline: letterhead?.tagline ?? null,
      footer: letterhead?.footer ?? null,
    },
    branches: (await listBranches(tx))
      .filter((branch) => branch.active)
      .map(({ name, address, city, state, pinCode, phone }) => ({
        name,
        address,
        city,
        state,
        pinCode,
        phone,
      })),
    doctor: {
      name: doctor.fullName,
      registrationNumber: doctor.registrationNumber,
      qualifications: profile?.qualifications ?? null,
    },
    patient: {
      name: patient.fullName,
      sex: patient.sex,
      dateOfBirth: patient.dateOfBirth,
      dateOfBirthEstimated: patient.dateOfBirthEstimated,
    },
  };
}

export function signingOperations(referenceFor: ReferenceFor) {
  return {
    sign: defineCommand({
      permission: may.signPrescriptions,
      input: signPrescriptionInput,
      async run({ tx, actor, input }) {
        if (actor.kind !== 'staff') {
          throw new AppError('forbidden', 'You do not have permission.');
        }
        // Also keeps two signings, or a save and a signing, one after the other.
        await holdPatients(tx);
        const { date } = input;
        const { patient, rows } = await writtenFor(tx, input.patientId);
        if (!noteStillOpen(date, todayInIndia(new Date()))) {
          throw new AppError('validation_failed', 'That visit is too long ago to sign.');
        }
        const saved = asWritten(
          rows.find(
            (row) =>
              row.patientId === patient.id &&
              row.membershipId === actor.staffId &&
              row.date === date,
          ),
        );
        if (!samePrescription(saved, input.prescription)) {
          throw new AppError('conflict', 'The prescription was changed elsewhere.');
        }
        if (saved.items.some((line) => lineProblems(line).length > 0)) {
          throw new AppError('validation_failed', 'A line of the prescription is not complete.');
        }

        const records = await patientGroup(tx, patient.id);
        const versions = (
          await signedFor(
            tx,
            records.map((record) => record.id),
          )
        ).filter((row) => row.membershipId === actor.staffId && row.date === date);
        const last = Math.max(0, ...versions.map((row) => row.version));
        const before = versions.find((row) => row.version === last);
        // An empty one withdraws what was signed before, and means nothing otherwise.
        if (!before && saved.items.length === 0 && !saved.advice.trim()) {
          throw new AppError('validation_failed', 'There is nothing to sign.');
        }

        const report =
          saved.items.length > 0
            ? await reportFor(
                tx,
                await referenceFor(actor).catch(() => null),
                patient.id,
                saved.items,
                { membershipId: actor.staffId, date },
              )
            : { source: null, warnings: [], notChecked: [] };
        const overrides = (saved.overrides ?? []).filter((one) =>
          report.warnings.some((warning) => overrideFor(warning, [one])),
        );
        const signing = { ...saved, overrides };
        // Sent again after a lost answer, or pressed twice: it is signed already.
        const kept = before && asWritten(before);
        if (before && kept && samePrescription(kept, signing)) {
          const same = { ...logged(date, kept), version: last };
          return {
            result: { signedId: before.id },
            audit: [
              { entityType: 'prescription', entityId: patient.id, before: same, after: same },
            ],
          };
        }
        if (unexplained(report.warnings, overrides).length > 0) {
          throw new AppError('validation_failed', 'A severe warning has no reason recorded.');
        }
        if (findingsOf(report).some((one) => !input.checked.includes(one))) {
          throw new AppError('conflict', 'The safety check found something new.');
        }

        const signedId = await addSignedPrescription(tx, {
          clinicId: actor.clinicId,
          patientId: patient.id,
          membershipId: actor.staffId,
          date,
          version: last + 1,
          signedAt: new Date(),
          items: saved.items,
          advice: saved.advice,
          overrides: overrides.length > 0 ? overrides : null,
          safety: report,
          sheet: await sheetFor(tx, actor.staffId, patient, date),
        });
        return {
          result: { signedId },
          audit: [
            {
              entityType: 'prescription',
              entityId: patient.id,
              ...(kept && { before: { ...logged(date, kept), version: last } }),
              after: {
                ...logged(date, signing),
                version: last + 1,
                notChecked: findingsOf({ warnings: [], notChecked: report.notChecked }),
              },
            },
          ],
        };
      },
    }),
  };
}
