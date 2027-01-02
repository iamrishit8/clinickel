/** Photos of paper: kept, listed and shown. Doctors only, with the visit note's permissions. */
import {
  keepPageInput,
  patientInput,
  readPageInput,
  type PageReading,
  type PaperPage,
  type PaperPages,
} from '@clinickel/contracts';
import { AppError, CLINICAL_PERMISSIONS as may, newId, todayInIndia } from '@clinickel/core';
import {
  currentPatients,
  findPaperPage,
  insertPaperPage,
  latestReadings,
  listMemberships,
  paperPagesFor,
  paperReviewsFor,
  patientGroup,
} from '@clinickel/db';
import { holdPatients, inUse } from '../patients/commands.ts';
import { defineCommand, defineQuery, staffOf } from '../pipeline/command.ts';
import type { ReferenceFor } from '../prescribing/reference.ts';
import { matcherFor, type Matcher } from './matching.ts';
import { readerState, type ReaderFor } from './reader.ts';
import { readingOf } from './reading.ts';

/** A day ahead, for a device whose clock runs fast around midnight. */
const latest = () => todayInIndia(new Date(Date.now() + 86_400_000));

export const keepPage = defineCommand({
  permission: may.writeNotes,
  input: keepPageInput,
  async run({ tx, actor, input }) {
    await holdPatients(tx);
    const patient = await inUse(tx, input.patientId);
    // No limit on how old: a photo that waited on a device must not be lost.
    if (input.date > latest()) {
      throw new AppError('validation_failed', 'Check the date on this device.');
    }
    const id = newId();
    await insertPaperPage(tx, {
      ...input,
      id,
      clinicId: actor.clinicId,
      patientId: patient.id,
      membershipId: staffOf(actor).staffId,
    });
    const { date, sharpness, glare, edges } = input;
    return {
      result: null,
      // The picture itself is in the ledger, which is never changed.
      audit: [
        {
          entityType: 'paper_page',
          entityId: patient.id,
          after: { date, edges, sharpness, glare },
        },
      ],
    };
  },
});

export const listPages = (readers: ReaderFor, referenceFor: ReferenceFor) =>
  defineQuery({
    permission: may.readNotes,
    input: patientInput,
    async run({ tx, actor, input }) {
      const [patient] = await currentPatients(tx, [input.patientId]);
      if (!patient) throw new AppError('not_found', 'That patient was not found.');
      const records = await patientGroup(tx, patient.id);
      const staff = new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));
      const rows = await paperPagesFor(
        tx,
        records.map((record) => record.id),
      );
      const readings = await latestReadings(
        tx,
        rows.map((row) => row.id),
      );
      const reviews = await paperReviewsFor(
        tx,
        rows.map((row) => row.id),
      );
      let matcher: Matcher | undefined;
      const pages: PaperPage[] = [];
      for (const { membershipId, ...page } of rows) {
        let reading: PageReading;
        const kept = readingOf(readings.get(page.id));
        if (kept.status === 'read') {
          matcher ??= await matcherFor(tx, actor, referenceFor, patient);
          const { databaseSearched } = matcher;
          reading = {
            ...kept,
            matches: matcher.match(kept.draft),
            learnt: matcher.fill(kept.draft),
            databaseSearched,
          };
        } else reading = kept;
        const done = reviews.get(page.id);
        pages.push({
          ...page,
          doctor: staff.get(membershipId) ?? null,
          reading,
          review: done
            ? {
                outcome: done.outcome,
                date: done.date,
                doctor: staff.get(done.membershipId) ?? null,
              }
            : null,
        });
      }
      const result: PaperPages = {
        pages,
        reader: readerState(readers(actor.clinicId)),
      };
      return { result, viewed: [{ entityType: 'paper_page', entityId: patient.id }] };
    },
  });

export const readPage = defineQuery({
  permission: may.readNotes,
  input: readPageInput,
  async run({ tx, input }) {
    const page = await findPaperPage(tx, input.id);
    if (!page) throw new AppError('not_found', 'That page was not found.');
    return {
      result: { image: page.image },
      viewed: [{ entityType: 'paper_page', entityId: page.patientId }],
    };
  },
});
