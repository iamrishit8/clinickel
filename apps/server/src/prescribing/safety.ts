/** The safety check of a prescription being written. Run through `query`. */
import {
  checkPrescriptionInput,
  type PrescriptionLine,
  type SafetyReport,
} from '@clinickel/contracts';
import {
  AppError,
  checkSafety,
  clinicalStanding,
  PRESCRIPTION_PERMISSIONS as may,
  todayInIndia,
} from '@clinickel/core';
import { currentPatients, type TenantTx } from '@clinickel/db';
import { factsOf } from '../encounters/standing.ts';
import { defineQuery } from '../pipeline/command.ts';
import { prescribedFor } from './in-use.ts';
import type { Reference, ReferenceFor } from './reference.ts';

/** The signed prescription being corrected does not warn against its own replacement. */
interface Writing {
  membershipId: string;
  date: string;
}

export async function reportFor(
  tx: TenantTx,
  reference: Reference | null,
  patientId: string,
  lines: readonly PrescriptionLine[],
  writing: Writing,
): Promise<SafetyReport> {
  const today = todayInIndia(new Date());
  const standing = clinicalStanding(await factsOf(tx, patientId));
  const prescribed = await prescribedFor(tx, patientId, today, writing);
  const report = checkSafety({
    lines,
    current: [...standing.medicines.map((fact) => fact.name ?? ''), ...prescribed],
    allergies: {
      recorded: standing.allergyState !== 'not_recorded',
      names: standing.allergies.map((fact) => fact.name ?? ''),
    },
    knowledge: reference?.safety ?? null,
    brands: reference?.brands ?? [],
    today,
  });
  return {
    source: reference && { ...reference.catalogue, updatedOn: reference.safety.updatedOn },
    ...report,
  };
}

export function safetyOperations(referenceFor: ReferenceFor) {
  return {
    check: defineQuery({
      permission: may.readPrescriptions,
      input: checkPrescriptionInput,
      async run({ tx, actor, input }) {
        const [patient] = await currentPatients(tx, [input.patientId]);
        if (!patient) throw new AppError('not_found', 'That patient was not found.');
        // A database that cannot be read is one that is not there: the check says so.
        const reference = await referenceFor(actor).catch(() => null);
        const result = await reportFor(tx, reference, patient.id, input.items, {
          membershipId: actor.kind === 'staff' ? actor.staffId : '',
          date: todayInIndia(new Date()),
        });
        return { result, viewed: [{ entityType: 'prescription', entityId: patient.id }] };
      },
    }),
  };
}
