/** Putting the rows of visit notes, a section each, back together as notes. */
import type { NoteText } from '@clinickel/contracts';
import { emptyNote } from '@clinickel/core';
import { patientGroup, visitNotesFor, type TenantTx, type VisitNoteRow } from '@clinickel/db';

/** Everything written for the person in `patientId` and the records merged into it. */
export async function notesOf(tx: TenantTx, patientId: string) {
  const records = await patientGroup(tx, patientId);
  return visitNotesFor(
    tx,
    records.map((record) => record.id),
  );
}

/** One note from the rows of one visit. */
export function noteOf(rows: readonly VisitNoteRow[]): NoteText {
  const note = emptyNote();
  for (const row of rows) note[row.section] = row.text;
  return note;
}

/** One note for each record, doctor and date that has anything written, in the rows' order. */
export function visitsWritten(rows: readonly VisitNoteRow[]) {
  const visits = new Map<string, VisitNoteRow[]>();
  for (const row of rows) {
    const key = `${row.date} ${row.membershipId} ${row.patientId}`;
    visits.set(key, [...(visits.get(key) ?? []), row]);
  }
  return [...visits.values()]
    .filter((of) => of.some((row) => row.text.trim() !== ''))
    .map((of) => {
      const [{ date, membershipId }] = of as [VisitNoteRow];
      return { date, membershipId, text: noteOf(of) };
    });
}
