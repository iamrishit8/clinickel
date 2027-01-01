/** The one-page summary of a patient. Run through `query`. */
import {
  patientInput,
  type ClinicalEntry,
  type ClinicalSummary,
  type ListedKind,
} from '@clinickel/contracts';
import { AppError, CLINICAL_PERMISSIONS as may, clinicalStanding } from '@clinickel/core';
import {
  currentPatients,
  listBranches,
  listMemberships,
  patientGroup,
  visitsSeen,
} from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';
import { factsOf } from './standing.ts';

export const readClinicalSummary = defineQuery({
  permission: may.readNotes,
  input: patientInput,
  async run({ tx, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const standing = clinicalStanding(await factsOf(tx, patient.id));
    const records = await patientGroup(tx, patient.id);
    const visits = await visitsSeen(
      tx,
      records.map((record) => record.id),
    );
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const branches = new Map((await listBranches(tx)).map((one) => [one.id, one.name]));

    type Fact = (typeof standing.allergies)[number];
    const entryOf = (fact: Fact): ClinicalEntry => ({
      id: fact.id,
      name: fact.name ?? '',
      note: fact.note,
      recordedAt: fact.recordedAt.toISOString(),
      recordedBy: staff.get(fact.recordedBy) ?? null,
    });
    const none = standing.noKnownAllergies;
    const [last] = visits;
    const result: ClinicalSummary = {
      allergies: {
        state: standing.allergyState,
        entries: standing.allergies.map(entryOf),
        asked: none && {
          at: none.recordedAt.toISOString(),
          by: staff.get(none.recordedBy) ?? null,
        },
      },
      medicines: standing.medicines.map(entryOf),
      conditions: standing.conditions.map(entryOf),
      ended: standing.ended.map(({ entry, ending }) => ({
        ...entryOf(entry),
        kind: entry.kind as ListedKind,
        reason: ending.endedReason ?? 'mistake',
        endedAt: ending.recordedAt.toISOString(),
        endedBy: staff.get(ending.recordedBy) ?? null,
      })),
      lastVisit: last
        ? {
            date: last.date,
            doctor: staff.get(last.membershipId) ?? null,
            branch: branches.get(last.branchId) ?? null,
          }
        : null,
      visits: visits.length,
    };
    return { result, viewed: [{ entityType: 'clinical_note', entityId: patient.id }] };
  },
});
