/**
 * What a doctor does with a photographed page: takes what they have checked into today's note and
 * prescription, or sets the page aside. Both stay drafts until signed, like anything typed.
 */
import { setAsidePageInput, usePageInput, type UsedPage } from '@clinickel/contracts';
import {
  addReadLines,
  addToNote,
  AppError,
  applyLearnt,
  CLINICAL_PERMISSIONS as may,
  describeSalts,
  isAllowed,
  NOTE_SECTIONS,
  PRESCRIPTION_PERMISSIONS,
  reviewProblem,
  todayInIndia,
} from '@clinickel/core';
import {
  findPaperPage,
  insertPaperReview,
  latestReadings,
  paperReviewsFor,
  saveNoteSection,
  savePrescriptionRow,
  type TenantTx,
} from '@clinickel/db';
import { notesOf, noteOf } from '../encounters/notes.ts';
import { holdPatients } from '../patients/commands.ts';
import { defineCommand, staffOf } from '../pipeline/command.ts';
import { asWritten, logged, writtenFor } from '../prescribing/prescriptions.ts';
import { learntBy } from './learning.ts';
import { readingOf } from './reading.ts';

/** The page, if nothing has been done with it yet. */
async function untouched(tx: TenantTx, id: string) {
  const page = await findPaperPage(tx, id);
  if (!page) throw new AppError('not_found', 'That page was not found.');
  if ((await paperReviewsFor(tx, [id])).has(id)) {
    throw new AppError('conflict', 'That page has already been dealt with.');
  }
  return page;
}

export const usePage = defineCommand({
  permission: may.writeNotes,
  input: usePageInput,
  async run({ tx, actor, input }) {
    if (!isAllowed(actor, PRESCRIPTION_PERMISSIONS.writePrescriptions)) {
      throw new AppError('forbidden', 'You do not have permission.');
    }
    const author = staffOf(actor).staffId;
    // Also keeps a save of the note or prescription, and a second use of the page, waiting.
    await holdPatients(tx);
    const page = await untouched(tx, input.id);
    // The record in use, should the page's have been merged since.
    const { patient, rows: prescribed } = await writtenFor(tx, page.patientId);
    const kept = readingOf((await latestReadings(tx, [page.id])).get(page.id));
    if (kept.status !== 'read') throw new AppError('conflict', 'That page has not been read.');
    const { review } = input;
    // The screen does not offer to save these; a request that has them is not to be trusted.
    const filled = applyLearnt(kept.draft, await learntBy(tx, author));
    if (reviewProblem(kept.draft, review, filled)) {
      throw new AppError('validation_failed', 'Not everything on the page has been checked.');
    }
    const date = todayInIndia(new Date());
    const ids = { clinicId: actor.clinicId, patientId: patient.id, membershipId: author, date };

    const rows = await notesOf(tx, patient.id);
    const note = noteOf(
      rows.filter(
        (row) => row.patientId === patient.id && row.membershipId === author && row.date === date,
      ),
    );
    const nextNote = addToNote(note, review);
    if (!nextNote) throw new AppError('validation_failed', 'The note would be too long.');
    const changed = NOTE_SECTIONS.filter((section) => nextNote[section] !== note[section]);
    for (const section of changed) {
      await saveNoteSection(tx, { ...ids, section, text: nextNote[section] });
    }

    const written = prescribed.find(
      (row) => row.patientId === patient.id && row.membershipId === author && row.date === date,
    );
    const prescription = asWritten(written);
    const lines = addReadLines(prescription.items, review.medicines);
    if (!lines) throw new AppError('validation_failed', 'The prescription would be too long.');
    const nextPrescription = { ...prescription, items: lines.items };
    if (lines.added.length > 0) {
      await savePrescriptionRow(tx, {
        ...ids,
        items: lines.items,
        advice: prescription.advice,
        overrides: prescription.overrides?.length ? prescription.overrides : null,
      });
    }

    await insertPaperReview(tx, {
      clinicId: actor.clinicId,
      pageId: page.id,
      membershipId: author,
      date,
      outcome: 'used',
      review,
    });

    const sections = (from: typeof note) =>
      Object.fromEntries([['date', date], ...changed.map((section) => [section, from[section]])]);
    const result: UsedPage = {
      added: lines.added.length,
      alreadyThere: lines.alreadyThere.map((line) => line.brand ?? describeSalts(line.salts)),
    };
    return {
      result: { ...result },
      audit: [
        { entityType: 'paper_page', entityId: patient.id, after: { pageId: page.id, date } },
        ...(changed.length > 0
          ? [
              {
                entityType: 'clinical_note',
                entityId: patient.id,
                before: sections(note),
                after: sections(nextNote),
              },
            ]
          : []),
        ...(lines.added.length > 0
          ? [
              {
                entityType: 'prescription',
                entityId: patient.id,
                before: logged(date, prescription),
                after: logged(date, nextPrescription),
              },
            ]
          : []),
      ],
    };
  },
});

export const setAsidePage = defineCommand({
  permission: may.writeNotes,
  input: setAsidePageInput,
  async run({ tx, actor, input }) {
    await holdPatients(tx);
    const page = await untouched(tx, input.id);
    const date = todayInIndia(new Date());
    await insertPaperReview(tx, {
      clinicId: actor.clinicId,
      pageId: page.id,
      membershipId: staffOf(actor).staffId,
      date,
      outcome: 'set_aside',
      review: null,
    });
    return {
      result: null,
      audit: [
        { entityType: 'paper_page', entityId: page.patientId, after: { pageId: page.id, date } },
      ],
    };
  },
});
