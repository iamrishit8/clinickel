/** Writing and reading prescriptions. Run these through `execute` and `query`; signing is in `sign.ts`. */
import {
  patientInput,
  savePrescriptionInput,
  type Prescription,
  type Prescriptions,
} from '@clinickel/contracts';
import {
  AppError,
  currentVersions,
  describeLine,
  emptyPrescription,
  lineProblems,
  noteStillOpen,
  PRESCRIPTION_PERMISSIONS as may,
  samePrescription,
  todayInIndia,
  visitKey,
} from '@clinickel/core';
import {
  currentPatients,
  listMemberships,
  patientGroup,
  prescriptionsFor,
  savePrescriptionRow,
  signedFor,
  type PrescriptionRow,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand, defineQuery } from '../pipeline/command.ts';

/** The record in use, and everything written for it and the records merged into it. */
export async function writtenFor(tx: TenantTx, patientId: string) {
  const [patient] = await currentPatients(tx, [patientId]);
  if (!patient) throw new AppError('not_found', 'That patient was not found.');
  const records = await patientGroup(tx, patient.id);
  const rows = await prescriptionsFor(
    tx,
    records.map((record) => record.id),
  );
  return { patient, rows };
}

export const asWritten = (
  row: Pick<PrescriptionRow, 'items' | 'advice' | 'overrides'> | undefined,
): Prescription =>
  row
    ? {
        items: row.items,
        advice: row.advice,
        ...(row.overrides?.length && { overrides: row.overrides }),
      }
    : emptyPrescription();

export const logged = (date: string, { items, advice, overrides }: Prescription) => ({
  date,
  lines: items.map(describeLine),
  advice,
  ...(overrides?.length && {
    overrides: overrides.map(({ key, reason }) => `${key}: ${reason}`),
  }),
});

export const savePrescription = defineCommand({
  permission: may.writePrescriptions,
  input: savePrescriptionInput,
  async run({ tx, actor, input }) {
    // Nothing but a signed-in doctor is permitted to get here.
    if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
    // Also makes saves of one prescription wait for each other.
    await holdPatients(tx);
    const { date, seen, prescription } = input;
    const { patient, rows } = await writtenFor(tx, input.patientId);
    // A prescription is written over the same days as the visit's note.
    if (!noteStillOpen(date, todayInIndia(new Date()))) {
      throw new AppError(
        'validation_failed',
        'That visit is too long ago to write its prescription.',
      );
    }
    if (prescription.items.some((line) => lineProblems(line).length > 0)) {
      throw new AppError('validation_failed', 'A line of the prescription is not complete.');
    }
    const current = asWritten(
      rows.find(
        (row) =>
          row.patientId === patient.id && row.membershipId === actor.staffId && row.date === date,
      ),
    );
    // The same again, as after the other server saved it first, is no clash.
    if (!samePrescription(current, prescription) && !samePrescription(current, seen)) {
      throw new AppError('conflict', 'The prescription was changed elsewhere.');
    }
    await savePrescriptionRow(tx, {
      clinicId: actor.clinicId,
      patientId: patient.id,
      membershipId: actor.staffId,
      date,
      items: prescription.items,
      advice: prescription.advice,
      overrides: prescription.overrides?.length ? prescription.overrides : null,
    });
    return {
      result: null,
      // Against the patient, so that the log can name them and be narrowed to them.
      audit: [
        {
          entityType: 'prescription',
          entityId: patient.id,
          before: logged(date, current),
          after: logged(date, prescription),
        },
      ],
    };
  },
});

/** Today's prescription of the doctor asking, and every other one of the patient. */
export const readPrescriptions = defineQuery({
  permission: may.readPrescriptions,
  input: patientInput,
  async run({ tx, actor, input }) {
    const { patient, rows } = await writtenFor(tx, input.patientId);
    const today = todayInIndia(new Date());
    const author = actor.kind === 'staff' ? actor.staffId : '';
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const mine = rows.find(
      (row) => row.patientId === patient.id && row.membershipId === author && row.date === today,
    );
    const versions = await signedFor(
      tx,
      (await patientGroup(tx, patient.id)).map((record) => record.id),
    );
    const standing = new Map(currentVersions(versions).map((one) => [visitKey(one), one]));
    const result: Prescriptions = {
      today,
      mine: asWritten(mine),
      earlier: rows
        .filter((row) => row !== mine)
        .map((row) => {
          const signed = standing.get(visitKey(row));
          return {
            date: row.date,
            doctor: staff.get(row.membershipId) ?? null,
            signed: signed !== undefined,
            prescription: asWritten(signed ?? row),
          };
        })
        .filter(({ prescription: { items, advice } }) => items.length > 0 || advice.trim() !== ''),
      signed: versions.map((row) => ({
        id: row.id,
        date: row.date,
        version: row.version,
        signedAt: row.signedAt.toISOString(),
        prescription: asWritten(row),
        safety: row.safety,
        sheet: row.sheet,
        current: standing.get(visitKey(row)) === row,
        // Only what this screen writes is signed again from it.
        mine: row.membershipId === author && row.patientId === patient.id,
      })),
    };
    return { result, viewed: [{ entityType: 'prescription', entityId: patient.id }] };
  },
});
