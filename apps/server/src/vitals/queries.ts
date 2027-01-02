/** A patient's vital signs. Run through `query`. */
import { patientInput, VITAL_MEASURES, type VitalsAnswer } from '@clinickel/contracts';
import { AppError, emptyVitals, VITALS_PERMISSIONS as may } from '@clinickel/core';
import { currentPatients, listMemberships } from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';
import { readingsOf } from './readings.ts';

export const readVitals = defineQuery({
  permission: may.read,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const result: VitalsAnswer = {
      readings: (await readingsOf(tx, patient.id)).map((row) => ({
        id: row.id,
        takenAt: row.takenAt.toISOString(),
        recordedBy: staff.get(row.recordedBy) ?? null,
        values: Object.assign(
          emptyVitals(),
          Object.fromEntries(VITAL_MEASURES.map((key) => [key, row[key]])),
        ),
      })),
    };
    return { result, viewed: [{ entityType: 'vitals', entityId: patient.id }] };
  },
});
