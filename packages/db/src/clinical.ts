/** Clinical summary entries, which can only be added and read, and visit notes. */
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import {
  clinicalEntries,
  inkEntries,
  paperPages,
  patients,
  paperReadingRequests,
  paperReadings,
  paperReviews,
  visitNotes,
} from './schema/index.ts';

export type ClinicalEntryRow = typeof clinicalEntries.$inferSelect;
export type InkEntryRow = typeof inkEntries.$inferSelect;
export type VisitNoteRow = typeof visitNotes.$inferSelect;

/** Pass every record of the person (`patientGroup`). Oldest first. */
export const clinicalEntriesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(clinicalEntries)
    .where(inArray(clinicalEntries.patientId, patientIds))
    .orderBy(asc(clinicalEntries.createdAt), asc(clinicalEntries.id));

export async function findClinicalEntry(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(clinicalEntries).where(eq(clinicalEntries.id, id));
  return row;
}

export async function insertClinicalEntry(
  tx: TenantTx,
  entry: typeof clinicalEntries.$inferInsert,
) {
  await tx.insert(clinicalEntries).values(entry);
}

/** Every section of every note of the person (`patientGroup`), latest visit first. */
export const visitNotesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(visitNotes)
    .where(inArray(visitNotes.patientId, patientIds))
    .orderBy(desc(visitNotes.date), asc(visitNotes.createdAt), asc(visitNotes.id));

export async function saveNoteSection(tx: TenantTx, row: typeof visitNotes.$inferInsert) {
  await tx
    .insert(visitNotes)
    .values(row)
    .onConflictDoUpdate({
      target: [
        visitNotes.clinicId,
        visitNotes.patientId,
        visitNotes.membershipId,
        visitNotes.date,
        visitNotes.section,
      ],
      set: { text: row.text, updatedAt: new Date() },
    });
}

/** Every save of handwriting for the person (`patientGroup`), oldest first. */
export const inkEntriesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(inkEntries)
    .where(inArray(inkEntries.patientId, patientIds))
    .orderBy(asc(inkEntries.createdAt), asc(inkEntries.id));

export async function insertInkEntry(tx: TenantTx, entry: typeof inkEntries.$inferInsert) {
  await tx.insert(inkEntries).values(entry);
}

export type PaperPageRow = typeof paperPages.$inferSelect;

/** Without their pictures, which are large and asked for one at a time. Latest first. */
export const paperPagesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select({
      id: paperPages.id,
      membershipId: paperPages.membershipId,
      date: paperPages.date,
      width: paperPages.width,
      height: paperPages.height,
      sharpness: paperPages.sharpness,
      glare: paperPages.glare,
    })
    .from(paperPages)
    .where(inArray(paperPages.patientId, patientIds))
    .orderBy(desc(paperPages.date), desc(paperPages.createdAt), desc(paperPages.id));

export async function findPaperPage(tx: TenantTx, id: string): Promise<PaperPageRow | undefined> {
  const [page] = await tx.select().from(paperPages).where(eq(paperPages.id, id));
  return page;
}

export async function insertPaperPage(tx: TenantTx, page: typeof paperPages.$inferInsert) {
  await tx.insert(paperPages).values(page);
}

export type PaperReadingRow = typeof paperReadings.$inferSelect;

export interface ReadingRequest {
  id: string;
  pageId: string;
  createdAt: Date;
  /** Empty while it waits. Hub and cloud may each have answered: a draft counts before a failure. */
  outcomes: PaperReadingRow[];
}

/** The latest request for each of these pages that has one, by page. */
export async function latestReadings(
  tx: TenantTx,
  pageIds: string[],
): Promise<Map<string, ReadingRequest>> {
  const requests = await tx
    .select()
    .from(paperReadingRequests)
    .where(inArray(paperReadingRequests.pageId, pageIds))
    .orderBy(asc(paperReadingRequests.createdAt), asc(paperReadingRequests.id));
  const latest = new Map(requests.map((request) => [request.pageId, request]));
  const ids = [...latest.values()].map((request) => request.id);
  const outcomes = ids.length
    ? await tx
        .select()
        .from(paperReadings)
        .where(inArray(paperReadings.requestId, ids))
        .orderBy(asc(paperReadings.createdAt), asc(paperReadings.id))
    : [];
  return new Map(
    [...latest].map(([pageId, { id, createdAt }]) => [
      pageId,
      { id, pageId, createdAt, outcomes: outcomes.filter((one) => one.requestId === id) },
    ]),
  );
}

export async function findReadingRequest(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(paperReadingRequests).where(eq(paperReadingRequests.id, id));
  return row;
}

export const readingsOf = (tx: TenantTx, requestId: string) =>
  tx.select().from(paperReadings).where(eq(paperReadings.requestId, requestId));

export async function insertReadingRequest(
  tx: TenantTx,
  request: typeof paperReadingRequests.$inferInsert,
) {
  await tx.insert(paperReadingRequests).values(request);
}

export async function insertPaperReading(tx: TenantTx, reading: typeof paperReadings.$inferInsert) {
  await tx.insert(paperReadings).values(reading);
}

export async function insertPaperReview(tx: TenantTx, row: typeof paperReviews.$inferInsert) {
  await tx.insert(paperReviews).values(row);
}

/** The first thing done with each of these pages, by page: hub and cloud may each have acted. */
/** A doctor's latest used pages, oldest first: what was read, and what they made of it. */
export async function pastPageReviews(tx: TenantTx, membershipId: string, limit: number) {
  const rows = await tx
    .select({
      date: paperReviews.date,
      review: paperReviews.review,
      draft: paperReadings.draft,
      dateOfBirth: patients.dateOfBirth,
    })
    .from(paperReviews)
    .innerJoin(paperPages, eq(paperPages.id, paperReviews.pageId))
    .innerJoin(patients, eq(patients.id, paperPages.patientId))
    .innerJoin(paperReadingRequests, eq(paperReadingRequests.pageId, paperPages.id))
    .innerJoin(
      paperReadings,
      and(eq(paperReadings.requestId, paperReadingRequests.id), isNotNull(paperReadings.draft)),
    )
    .where(and(eq(paperReviews.membershipId, membershipId), eq(paperReviews.outcome, 'used')))
    .orderBy(desc(paperReviews.createdAt), desc(paperReviews.id))
    .limit(limit);
  return rows.reverse();
}

export async function paperReviewsFor(tx: TenantTx, pageIds: string[]) {
  const rows = await tx
    .select()
    .from(paperReviews)
    .where(inArray(paperReviews.pageId, pageIds))
    .orderBy(desc(paperReviews.createdAt), desc(paperReviews.id));
  return new Map(rows.map((row) => [row.pageId, row]));
}
