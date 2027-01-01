/** The safety check of a prescription being written. Run through `query`. */
import { checkPrescriptionInput, type SafetyReport } from '@clinickel/contracts';
import {
  AppError,
  checkSafety,
  clinicalStanding,
  PRESCRIPTION_PERMISSIONS as may,
  todayInIndia,
} from '@clinickel/core';
import { currentPatients } from '@clinickel/db';
import { factsOf } from '../encounters/standing.ts';
import { defineQuery } from '../pipeline/command.ts';
import type { ReferenceFor } from './reference.ts';

export function safetyOperations(referenceFor: ReferenceFor) {
  return {
    check: defineQuery({
      permission: may.readPrescriptions,
      input: checkPrescriptionInput,
      async run({ tx, actor, input }) {
        const [patient] = await currentPatients(tx, [input.patientId]);
        if (!patient) throw new AppError('not_found', 'That patient was not found.');
        const standing = clinicalStanding(await factsOf(tx, patient.id));
        // A database that cannot be read is one that is not there: the check says so.
        const reference = await referenceFor(actor).catch(() => null);
        const report = checkSafety({
          lines: input.items,
          current: standing.medicines.map((fact) => fact.name ?? ''),
          allergies: {
            recorded: standing.allergyState !== 'not_recorded',
            names: standing.allergies.map((fact) => fact.name ?? ''),
          },
          knowledge: reference?.safety ?? null,
          brands: reference?.brands ?? [],
          today: todayInIndia(new Date()),
        });
        const result: SafetyReport = {
          source: reference && { ...reference.catalogue, updatedOn: reference.safety.updatedOn },
          ...report,
        };
        return { result, viewed: [{ entityType: 'prescription', entityId: patient.id }] };
      },
    }),
  };
}
