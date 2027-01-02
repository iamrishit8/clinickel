/** The one-page summary of a patient. Run through `query`. */
import {
  patientInput,
  type ClinicalEntry,
  type ClinicalSummary,
  type ListedKind,
  type VisitInk,
  type VisitNotes,
} from '@clinickel/contracts';
import {
  AppError,
  CLINICAL_PERMISSIONS as may,
  clinicalStanding,
  todayInIndia,
} from '@clinickel/core';
import {
  currentPatients,
  listBranches,
  listMemberships,
  patientGroup,
  visitsSeen,
} from '@clinickel/db';
import { defineQuery } from '../pipeline/command.ts';
import { prescribedFor } from '../prescribing/in-use.ts';
import { inkRowsOf, inkSheet, sheetsWritten } from './ink.ts';
import { noteOf, notesOf, visitsWritten } from './notes.ts';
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
    const today = todayInIndia(new Date());
    const written = visitsWritten(await notesOf(tx, patient.id));
    const lastNote = written.find((one) => one.date < today);
    const sheet = sheetsWritten(await inkRowsOf(tx, patient.id)).find((one) => one.date < today);
    const prescribed = await prescribedFor(tx, patient.id, today);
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
      prescribed: prescribed.map(({ membershipId, ...medicine }) => ({
        ...medicine,
        doctor: staff.get(membershipId) ?? null,
      })),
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
      lastNote: lastNote
        ? {
            date: lastNote.date,
            doctor: staff.get(lastNote.membershipId) ?? null,
            text: lastNote.text,
          }
        : null,
      handwritingOn: sheet && (!lastNote || sheet.date >= lastNote.date) ? sheet.date : null,
    };
    return { result, viewed: [{ entityType: 'clinical_note', entityId: patient.id }] };
  },
});

/** Today's note of the doctor asking, and every other note of the patient. */
export const readVisitNotes = defineQuery({
  permission: may.readNotes,
  input: patientInput,
  async run({ tx, actor, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const today = todayInIndia(new Date());
    const author = actor.kind === 'staff' ? actor.staffId : '';
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const rows = await notesOf(tx, patient.id);
    const isMine = (row: (typeof rows)[number]) =>
      row.patientId === patient.id && row.membershipId === author && row.date === today;
    const result: VisitNotes = {
      today,
      mine: noteOf(rows.filter(isMine)),
      earlier: visitsWritten(rows.filter((row) => !isMine(row))).map((one) => ({
        date: one.date,
        doctor: staff.get(one.membershipId) ?? null,
        text: one.text,
      })),
    };
    return { result, viewed: [{ entityType: 'clinical_note', entityId: patient.id }] };
  },
});

/** Today's handwriting of the doctor asking, and every other sheet of the patient. */
export const readVisitInk = defineQuery({
  permission: may.readNotes,
  input: patientInput,
  async run({ tx, actor, input }) {
    const [patient] = await currentPatients(tx, [input.patientId]);
    if (!patient) throw new AppError('not_found', 'That patient was not found.');
    const today = todayInIndia(new Date());
    const author = actor.kind === 'staff' ? actor.staffId : '';
    const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
    const rows = await inkRowsOf(tx, patient.id);
    const isMine = (row: (typeof rows)[number]) =>
      row.patientId === patient.id && row.membershipId === author && row.date === today;
    const result: VisitInk = {
      today,
      mine: inkSheet(rows.filter(isMine)),
      earlier: sheetsWritten(rows.filter((row) => !isMine(row))).map((one) => ({
        date: one.date,
        doctor: staff.get(one.membershipId) ?? null,
        strokes: one.strokes,
      })),
    };
    return { result, viewed: [{ entityType: 'clinical_note', entityId: patient.id }] };
  },
});
