/** Recording what a patient is allergic to, has, and takes. Run these through `execute`. */
import {
  addClinicalEntryInput,
  endClinicalEntryInput,
  saveVisitNoteInput,
} from '@clinickel/contracts';
import {
  AppError,
  CLINICAL_PERMISSIONS as may,
  clinicalStanding,
  newId,
  noteChanges,
  noteStillOpen,
  sameClinicalName,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import {
  currentPatients,
  findClinicalEntry,
  insertClinicalEntry,
  saveNoteSection,
  type TenantTx,
} from '@clinickel/db';
import { holdPatients, mustBeCurrent } from '../patients/commands.ts';
import { defineCommand } from '../pipeline/command.ts';
import { noteOf, notesOf } from './notes.ts';
import { factsOf } from './standing.ts';

const recorder = (actor: Actor) => {
  // Nothing but a signed-in doctor is permitted to get here.
  if (actor.kind !== 'staff') throw new AppError('forbidden', 'You do not have permission.');
  return actor.staffId;
};

/** The person's record in use, whichever of their records the entry was made on. */
async function inUse(tx: TenantTx, patientId: string) {
  const [patient] = await currentPatients(tx, [patientId]);
  if (!patient) throw new AppError('not_found', 'That patient was not found.');
  return patient;
}

export const addClinicalEntry = defineCommand({
  permission: may.writeNotes,
  input: addClinicalEntryInput,
  async run({ tx, actor, input }) {
    const recordedBy = recorder(actor);
    await holdPatients(tx);
    const patient = await mustBeCurrent(tx, input.patientId);
    const standing = clinicalStanding(await factsOf(tx, patient.id));
    const { kind } = input;
    const name = input.kind === 'no_known_allergies' ? null : input.name;
    const note = input.kind === 'no_known_allergies' ? null : input.note;
    if (kind === 'no_known_allergies') {
      if (standing.allergies.length > 0) {
        throw new AppError('conflict', 'Allergies are listed for this patient.');
      }
    } else {
      const list = {
        allergy: standing.allergies,
        condition: standing.conditions,
        medicine: standing.medicines,
      }[kind];
      if (list.some((one) => sameClinicalName(one.name ?? '', name ?? ''))) {
        throw new AppError('conflict', 'That is already on the list.');
      }
    }
    const id = newId();
    await insertClinicalEntry(tx, {
      id,
      clinicId: actor.clinicId,
      patientId: patient.id,
      kind,
      name,
      note,
      recordedBy,
      // Taken under the lock, so that entries are in the order they were saved.
      createdAt: new Date(),
    });
    return {
      result: { id },
      // Against the patient, so that the log can name them and be narrowed to them.
      audit: [{ entityType: 'clinical_note', entityId: patient.id, after: { kind, name, note } }],
    };
  },
});

export const endClinicalEntry = defineCommand({
  permission: may.writeNotes,
  input: endClinicalEntryInput,
  async run({ tx, actor, input }) {
    const recordedBy = recorder(actor);
    await holdPatients(tx);
    const entry = await findClinicalEntry(tx, input.entryId);
    if (!entry || entry.endsId || entry.kind === 'no_known_allergies') {
      throw new AppError('not_found', 'That entry was not found.');
    }
    const patient = await inUse(tx, entry.patientId);
    const facts = await factsOf(tx, patient.id);
    if (facts.some((fact) => fact.endsId === entry.id)) {
      throw new AppError('conflict', 'That has already been taken off the list.');
    }
    const { kind, name, note } = entry;
    await insertClinicalEntry(tx, {
      id: newId(),
      clinicId: actor.clinicId,
      // With the entry it ends, so that separating merged records keeps them together.
      patientId: entry.patientId,
      kind,
      name,
      note,
      endsId: entry.id,
      endedReason: input.reason,
      recordedBy,
      createdAt: new Date(),
    });
    return {
      result: null,
      audit: [
        {
          entityType: 'clinical_note',
          entityId: patient.id,
          before: { kind, name, note },
          after: { kind, name, note, endedReason: input.reason },
        },
      ],
    };
  },
});

export const saveVisitNote = defineCommand({
  permission: may.writeNotes,
  input: saveVisitNoteInput,
  async run({ tx, actor, input }) {
    const author = recorder(actor);
    // Also makes saves of one note wait for each other.
    await holdPatients(tx);
    const patient = await inUse(tx, input.patientId);
    const { date, seen, note } = input;
    if (!noteStillOpen(date, todayInIndia(new Date()))) {
      throw new AppError('validation_failed', 'That visit is too long ago to write its note.');
    }
    const rows = await notesOf(tx, patient.id);
    const current = noteOf(
      rows.filter(
        (row) => row.patientId === patient.id && row.membershipId === author && row.date === date,
      ),
    );
    const { changed, conflicts } = noteChanges(current, seen, note);
    if (conflicts.length > 0) {
      throw new AppError('conflict', 'The note was changed elsewhere.');
    }
    for (const section of changed) {
      await saveNoteSection(tx, {
        clinicId: actor.clinicId,
        patientId: patient.id,
        membershipId: author,
        date,
        section,
        text: note[section],
      });
    }
    const pick = (from: typeof note) =>
      Object.fromEntries([['date', date], ...changed.map((section) => [section, from[section]])]);
    return {
      result: null,
      audit: [
        {
          entityType: 'clinical_note',
          entityId: patient.id,
          before: pick(current),
          after: pick(note),
        },
      ],
    };
  },
});
