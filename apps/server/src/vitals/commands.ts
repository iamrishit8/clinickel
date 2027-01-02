/** Recording vital signs and striking out wrong ones. Run these through `execute`. */
import {
  recordVitalsInput,
  strikeVitalsInput,
  VITAL_MEASURES,
  type VitalValues,
} from '@clinickel/contracts';
import {
  AppError,
  newId,
  takenAtAllowed,
  VITALS_PERMISSIONS as may,
  type Actor,
} from '@clinickel/core';
import {
  currentPatients,
  findVitalReading,
  insertVitalReading,
  patientGroup,
  vitalReadingsFor,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand } from '../pipeline/command.ts';

const recorder = (actor: Actor) => {
  // Nothing but signed-in staff is permitted to get here.
  if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
  return actor.staffId;
};

/** The person's record in use, whichever of their records is named. */
async function inUse(tx: TenantTx, patientId: string) {
  const [patient] = await currentPatients(tx, [patientId]);
  if (!patient) throw new AppError('not_found', 'That patient was not found.');
  return patient;
}

const measured = (values: VitalValues) =>
  Object.fromEntries(
    VITAL_MEASURES.filter((key) => values[key] !== null).map((key) => [key, values[key]]),
  );

export const recordVitals = defineCommand({
  permission: may.record,
  input: recordVitalsInput,
  async run({ tx, actor, input }) {
    const recordedBy = recorder(actor);
    const { patientId, takenAt: taken, ...values } = input;
    const takenAt = new Date(taken);
    if (!takenAtAllowed(takenAt, new Date())) {
      throw new AppError('validation_failed', 'Check the date and time on this device.');
    }
    await holdPatients(tx);
    const patient = await inUse(tx, patientId);
    const id = newId();
    await insertVitalReading(tx, {
      id,
      clinicId: actor.clinicId,
      patientId: patient.id,
      takenAt,
      ...values,
      recordedBy,
    });
    return {
      result: { id },
      audit: [
        {
          entityType: 'vitals',
          entityId: patient.id,
          after: { takenAt: taken, ...measured(values) },
        },
      ],
    };
  },
});

export const strikeVitals = defineCommand({
  permission: may.strike,
  input: strikeVitalsInput,
  async run({ tx, actor, input }) {
    const recordedBy = recorder(actor);
    await holdPatients(tx);
    const reading = await findVitalReading(tx, input.readingId);
    if (!reading || reading.strikesId) {
      throw new AppError('not_found', 'That reading was not found.');
    }
    const patient = await inUse(tx, reading.patientId);
    const records = await patientGroup(tx, patient.id);
    const rows = await vitalReadingsFor(
      tx,
      records.map((record) => record.id),
    );
    if (rows.some((row) => row.strikesId === reading.id)) {
      throw new AppError('conflict', 'That reading has already been removed.');
    }
    await insertVitalReading(tx, {
      id: newId(),
      clinicId: actor.clinicId,
      // With the reading it strikes, so that separating merged records keeps them together.
      patientId: reading.patientId,
      takenAt: reading.takenAt,
      strikesId: reading.id,
      recordedBy,
    });
    return {
      result: null,
      audit: [
        {
          entityType: 'vitals',
          entityId: patient.id,
          before: { takenAt: reading.takenAt.toISOString(), ...measured(reading) },
          after: { struckOut: true },
        },
      ],
    };
  },
});
